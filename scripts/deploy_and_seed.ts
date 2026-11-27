import fs from "node:fs";
import path from "node:path";
import type { Address } from "viem";
import {
  DEPLOY_DIR,
  deployWithFees,
  loadOrCreateKeys,
  makeClient,
  STUDIONET_EXPLORER,
  STUDIONET_RPC,
  writeWithFees,
} from "./studionet.js";

const STATE_PATH = path.join(DEPLOY_DIR, "state.local.json");
const PROOF_PATH = path.join(DEPLOY_DIR, "proof.json");
const RUNNER_PIN = "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0";

// 100% real third-party immutable scientific & systems benchmark URLs (probed live on StudioNet)
const URLS = {
  vllmPaper: "https://export.arxiv.org/api/query?id_list=2309.06180v1",
  vllmRepo: "https://raw.githubusercontent.com/vllm-project/vllm/361f362033facb21629c7ec4623a8a02af9051be/README.md",
  llamaCppRepo: "https://raw.githubusercontent.com/ggml-org/llama.cpp/6d8a8886fa44a4a404c58ace93052ea680193981/README.md",
  resnetPaper: "https://export.arxiv.org/api/query?id_list=1512.03385v1",
  imagenetGenPaper: "https://export.arxiv.org/api/query?id_list=1902.10811v2",
  flashAttnPaper: "https://export.arxiv.org/api/query?id_list=2205.14135v2",
  flashAttn2Paper: "https://export.arxiv.org/api/query?id_list=2307.08691v1",
  llmcRepo: "https://raw.githubusercontent.com/karpathy/llm.c/f1e2ace651495b74ae22d45d1723443fd00ecd3a/README.md",
  lmEvalRepo: "https://raw.githubusercontent.com/EleutherAI/lm-evaluation-harness/d6de81643928d653435c431bae19945d41d32520/README.md",
  mutableBranchBad: "https://raw.githubusercontent.com/karpathy/llm.c/master/README.md",
};

function loadState(): Record<string, any> {
  if (fs.existsSync(STATE_PATH)) {
    return JSON.parse(fs.readFileSync(STATE_PATH, "utf-8"));
  }
  return { contracts: {}, txs: [], scenarios: {} };
}

function saveState(state: Record<string, any>) {
  fs.mkdirSync(DEPLOY_DIR, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

function recordTx(
  state: Record<string, any>,
  label: string,
  contract: string,
  method: string,
  hash: string,
  ok: boolean,
  extra: Record<string, any> = {}
) {
  state.txs.push({
    label,
    contract,
    method,
    txHash: hash,
    explorerUrl: `${STUDIONET_EXPLORER}/transactions/${hash}`,
    executionSuccess: ok,
    recordedAt: new Date().toISOString(),
    ...extra,
  });
  saveState(state);
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function pollUntil(fn: () => Promise<boolean>, label: string, maxAttempts = 20, delayMs = 8000) {
  for (let i = 0; i < maxAttempts; i++) {
    if (await fn()) return true;
    console.log(`  [wait] ${label} (${i + 1}/${maxAttempts})...`);
    await sleep(delayMs);
  }
  return false;
}

async function main() {
  const keys = loadOrCreateKeys();
  const deployer = makeClient(keys.deployer);
  const sponsor = makeClient(keys.sponsor);
  const repA = makeClient(keys.replicatorA);
  const repB = makeClient(keys.replicatorB);

  console.log(`Accounts:\n  deployer=${deployer.account.address}\n  sponsor=${sponsor.account.address}\n  repA=${repA.account.address}\n  repB=${repB.account.address}`);

  const state = loadState();
  state.accounts = {
    deployer: deployer.account.address,
    sponsor: sponsor.account.address,
    replicatorA: repA.account.address,
    replicatorB: repB.account.address,
  };
  saveState(state);

  // 1. Deploy 3 contracts (resumable)
  if (!state.contracts.claimRegistry) {
    const d = await deployWithFees(deployer.client, path.resolve("contracts/claim_registry.py"), []);
    state.contracts.claimRegistry = d.address;
    recordTx(state, "deploy_claim_registry", "ClaimRegistry", "deploy", d.hash, true, { address: d.address });
  }
  const regAddr = state.contracts.claimRegistry as Address;

  if (!state.contracts.replicationEscrow) {
    const d = await deployWithFees(deployer.client, path.resolve("contracts/replication_escrow.py"), [regAddr]);
    state.contracts.replicationEscrow = d.address;
    recordTx(state, "deploy_replication_escrow", "ReplicationEscrow", "deploy", d.hash, true, { address: d.address });
  }
  const escAddr = state.contracts.replicationEscrow as Address;

  if (!state.contracts.replicationJudge) {
    const d = await deployWithFees(deployer.client, path.resolve("contracts/replication_judge.py"), [regAddr, escAddr]);
    state.contracts.replicationJudge = d.address;
    recordTx(state, "deploy_replication_judge", "ReplicationJudge", "deploy", d.hash, true, { address: d.address });
  }
  const jdgAddr = state.contracts.replicationJudge as Address;

  // Wire judge address on Registry and Escrow
  if (!state.scenarios.wiredJudge) {
    const w1 = await writeWithFees(deployer.client, regAddr, "set_judge_address", [jdgAddr]);
    recordTx(state, "wire_registry_judge", "ClaimRegistry", "set_judge_address", w1.hash, w1.ok);
    const w2 = await writeWithFees(deployer.client, escAddr, "set_judge_address", [jdgAddr]);
    recordTx(state, "wire_escrow_judge", "ReplicationEscrow", "set_judge_address", w2.hash, w2.ok);
    state.scenarios.wiredJudge = true;
    saveState(state);
  }

  // Scenario 1: Mutable URL guard rejection (expected deterministic revert)
  if (!state.scenarios.mutableUrlRejected) {
    console.log("\n=== Scenario 1: Mutable URL Guard Rejection ===");
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "Mutable Branch Test",
      "ML Systems",
      URLS.mutableBranchBad,
      "FineWeb-10B",
      "90 min training",
      "8xA100 80GB SXM",
      1000,
      100,
    ]);
    recordTx(state, "mutable_url_rejected", "ClaimRegistry", "register_claim", r.hash, r.ok, { expectedRevert: true });
    state.scenarios.mutableUrlRejected = { txHash: r.hash, rejected: !r.ok };
    saveState(state);
  }

  // Scenario 2: Vague claim rejected up front by validators (VAGUE -> REJECTED)
  if (!state.scenarios.vagueClaimRejected) {
    console.log("\n=== Scenario 2: Vague Claim Scope Rejection ===");
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "Ultra Fast AI Breakthrough",
      "Systems / Kernels",
      URLS.flashAttnPaper,
      "General AI Speed",
      "Dramatically faster state-of-the-art vibes and noticeably smoother performance",
      "Any modern GPU",
      1000,
      100,
    ]);
    recordTx(state, "vague_claim_rejected", "ClaimRegistry", "register_claim", r.hash, r.ok);
    const count = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const claim = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [count] })));
    console.log("  Vague claim stored:", claim.status, claim.scope_verdict);
    state.scenarios.vagueClaimRejected = { claimId: count, txHash: r.hash, status: claim.status, scopeVerdict: claim.scope_verdict };
    saveState(state);
  }

  // Scenario 3: vLLM PagedAttention (arXiv 2309.06180v1) -> Parity Violation Slash (llama.cpp CPU mismatch) -> Honest Confirmation Payout (vllm pinned README) & Withdraw
  if (!state.scenarios.vllmClaimId) {
    console.log("\n=== Scenario 3a: Register & Fund vLLM PagedAttention Claim ===");
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "vLLM PagedAttention 2x-4x Serving Throughput",
      "LLM Inference",
      URLS.vllmPaper,
      "LLM Serving Throughput vs FasterTransformer & Orca (PagedAttention)",
      "2x-4x higher serving throughput at equal latency compared to FasterTransformer and Orca with near-zero KV-cache waste",
      "NVIDIA A100 GPU LLM serving with PagedAttention KV-cache paging and continuous batching compared against FasterTransformer and Orca baselines",
      2000000000,
      1000,
    ]);
    recordTx(state, "register_vllm_claim", "ClaimRegistry", "register_claim", r.hash, r.ok);
    const cid = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const claim = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [cid] })));
    console.log("  vLLM claim:", cid, claim.status, claim.scope_verdict);
    if (claim.status !== "OPEN") throw new Error(`Expected OPEN for vLLM claim, got ${claim.status}`);

    const f = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid, 500, 50]);
    recordTx(state, "fund_vllm_bounty", "ReplicationEscrow", "fund_bounty", f.hash, f.ok);
    state.scenarios.vllmClaimId = cid;
    saveState(state);
  }
  const vllmCid = state.scenarios.vllmClaimId as number;

  if (!state.scenarios.vllmParitySlashDone) {
    console.log("\n=== Scenario 3b: Protocol Parity Violation Slash (llama.cpp CPU/quantized mismatch) ===");
    const st = await writeWithFees(repB.client, escAddr, "stake_bond", [vllmCid]);
    recordTx(state, "stake_bond_vllm_mismatch", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

    const subTx = await writeWithFees(repB.client, jdgAddr, "submit_replication", [
      vllmCid,
      URLS.llamaCppRepo,
      "REPRODUCED",
      1000,
    ]);
    recordTx(state, "submit_vllm_mismatch", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
    const allSubs = JSON.parse(String(await repB.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [vllmCid] })));
    const sid = allSubs[allSubs.length - 1].submission_id;

    const jTx = await writeWithFees(repB.client, jdgAddr, "judge_protocol_parity", [sid]);
    recordTx(state, "judge_parity_vllm_mismatch", "ReplicationJudge", "judge_protocol_parity", jTx.hash, jTx.ok);

    await pollUntil(async () => {
      const b = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [vllmCid] })));
      return Number(b.slashed_pool) >= 50 || Number(await repB.client.readContract({ address: escAddr, functionName: "get_bond", args: [vllmCid, repB.account.address] })) === 0;
    }, "waiting for finality-gated settlement on vLLM mismatch");

    const subAfter = JSON.parse(String(await repB.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
    const bountyAfter = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [vllmCid] })));
    console.log("  Mismatch outcome:", subAfter.parity_verdict, "slashed_pool:", bountyAfter.slashed_pool);
    state.scenarios.vllmParitySlashDone = { submissionId: sid, parityVerdict: subAfter.parity_verdict, slashedPool: bountyAfter.slashed_pool };
    saveState(state);
  }

  if (!state.scenarios.vllmConfirmedDone) {
    console.log("\n=== Scenario 3c: Honest Confirmation Payout & Withdrawal (vllm pinned README) ===");
    const st = await writeWithFees(repA.client, escAddr, "stake_bond", [vllmCid]);
    recordTx(state, "stake_bond_vllm_honest", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

    const subTx = await writeWithFees(repA.client, jdgAddr, "submit_replication", [
      vllmCid,
      URLS.vllmRepo,
      "REPRODUCED",
      1005,
    ]);
    recordTx(state, "submit_vllm_honest", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
    const allSubs = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [vllmCid] })));
    const sid = allSubs[allSubs.length - 1].submission_id;

    const pTx = await writeWithFees(repA.client, jdgAddr, "judge_protocol_parity", [sid]);
    recordTx(state, "judge_parity_vllm_honest", "ReplicationJudge", "judge_protocol_parity", pTx.hash, pTx.ok);

    const subMid = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
    console.log("  vLLM honest parity:", subMid.parity_verdict);
    if (subMid.parity_verdict === "PARITY_MET") {
      const mTx = await writeWithFees(repA.client, jdgAddr, "judge_metric_integrity", [sid]);
      recordTx(state, "judge_metric_vllm_honest", "ReplicationJudge", "judge_metric_integrity", mTx.hash, mTx.ok);
    }

    await pollUntil(async () => {
      const b = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [vllmCid] })));
      return b.status === "PAID";
    }, "waiting for finality-gated payout on vLLM bounty", 12, 8000);

    const bal = Number(await repA.client.readContract({ address: escAddr, functionName: "get_balance", args: [repA.account.address] }));
    console.log("  Replicator A credited balance:", bal);
    let withdrawTx = "";
    if (bal > 0) {
      const wTx = await writeWithFees(repA.client, escAddr, "withdraw", [bal]);
      recordTx(state, "withdraw_vllm_payout", "ReplicationEscrow", "withdraw", wTx.hash, wTx.ok, { amount: bal });
      withdrawTx = wTx.hash;
    }
    const subFinal = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
    state.scenarios.vllmConfirmedDone = { submissionId: sid, finalOutcome: subFinal.final_outcome, payoutCredited: bal, withdrawTx };
    saveState(state);
  }

  // Scenario 4a: Honest Confirmation Rewarded (FlashAttention 2205.14135v2 -> confirmed by FlashAttention-2 2307.08691v1)
  if (!state.scenarios.flashConfirmedDone) {
    console.log("\n=== Scenario 4a: Honest Confirmation Rewarded (FlashAttention -> FlashAttention-2) ===");
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "FlashAttention Exact IO-Aware GPU Attention Speedup",
      "Systems / Kernels",
      URLS.flashAttnPaper,
      "Exact IO-Aware Transformer Attention Speedup & Memory Efficiency",
      "Linear memory saving and 2-4x wall-clock speedup on GPU Transformer training with exact attention (no approximation)",
      "Exact IO-aware GPU attention using HBM/SRAM tiling on Transformer models (GPT-2 / BERT-large) without approximation",
      2000000000,
      1000,
    ]);
    recordTx(state, "register_flash_confirm_claim", "ClaimRegistry", "register_claim", r.hash, r.ok);
    const cid = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const cl = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [cid] })));
    console.log("  FlashAttention claim:", cid, cl.status, cl.scope_verdict);
    if (cl.status === "OPEN") {
      const f = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid, 450, 45]);
      recordTx(state, "fund_flash_confirm_bounty", "ReplicationEscrow", "fund_bounty", f.hash, f.ok);

      const st = await writeWithFees(repA.client, escAddr, "stake_bond", [cid]);
      recordTx(state, "stake_bond_flash_confirm", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

      const subTx = await writeWithFees(repA.client, jdgAddr, "submit_replication", [
        cid,
        URLS.flashAttn2Paper,
        "REPRODUCED",
        1012,
      ]);
      recordTx(state, "submit_flash_confirm", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
      const allSubs = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [cid] })));
      const sid = allSubs[allSubs.length - 1].submission_id;

      const pTx = await writeWithFees(repA.client, jdgAddr, "judge_protocol_parity", [sid]);
      recordTx(state, "judge_parity_flash_confirm", "ReplicationJudge", "judge_protocol_parity", pTx.hash, pTx.ok);

      const subMid = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
      console.log("  FlashAttention-2 parity:", subMid.parity_verdict);
      if (subMid.parity_verdict === "PARITY_MET") {
        const mTx = await writeWithFees(repA.client, jdgAddr, "judge_metric_integrity", [sid]);
        recordTx(state, "judge_metric_flash_confirm", "ReplicationJudge", "judge_metric_integrity", mTx.hash, mTx.ok);
      }

      await pollUntil(async () => {
        const b = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [cid] })));
        return b.status === "PAID";
      }, "waiting for finality-gated confirmation payout on FlashAttention bounty", 10, 8000);

      const subFinal = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
      const bal = Number(await repA.client.readContract({ address: escAddr, functionName: "get_balance", args: [repA.account.address] }));
      console.log("  FlashAttention final outcome:", subFinal.final_outcome, "Replicator A balance:", bal);
      if (bal > 0) {
        const wTx = await writeWithFees(repA.client, escAddr, "withdraw", [bal]);
        recordTx(state, "withdraw_flash_confirm_payout", "ReplicationEscrow", "withdraw", wTx.hash, wTx.ok, { amount: bal });
      }
      state.scenarios.flashConfirmedDone = { claimId: cid, submissionId: sid, finalOutcome: subFinal.final_outcome, payoutCredited: bal };
      saveState(state);
    }
  }

  // Scenario 4b: Honest Scientific Refutation Rewarded (ImageNet/CIFAR-10 ResNet 1512.03385v1 -> Refuted by Recht et al. 1902.10811v2)
  if (!state.scenarios.resnetRefutationDone) {
    console.log("\n=== Scenario 4b: Honest Scientific Refutation Rewarded (ImageNet/CIFAR-10 -> ImageNetV2) ===");
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "Deep Residual Networks ImageNet & CIFAR-10 Classification Accuracy",
      "Computer Vision",
      URLS.resnetPaper,
      "ImageNet & CIFAR-10 Image Classification Accuracy",
      "3.57% top-5 error on ImageNet test set with deep residual networks (152 layers on ImageNet, 100/1000 layers on CIFAR-10)",
      "Standard ImageNet and CIFAR-10 image classification test-set evaluation following original dataset protocol",
      2000000000,
      1000,
    ]);
    recordTx(state, "register_resnet_claim", "ClaimRegistry", "register_claim", r.hash, r.ok);
    const cid = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const cl = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [cid] })));
    console.log("  ResNet claim:", cid, cl.status, cl.scope_verdict);
    if (cl.status === "OPEN") {
      const f = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid, 400, 40]);
      recordTx(state, "fund_resnet_bounty", "ReplicationEscrow", "fund_bounty", f.hash, f.ok);

      const st = await writeWithFees(repA.client, escAddr, "stake_bond", [cid]);
      recordTx(state, "stake_bond_resnet_refute", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

      const subTx = await writeWithFees(repA.client, jdgAddr, "submit_replication", [
        cid,
        URLS.imagenetGenPaper,
        "FAILED_TO_REPRODUCE",
        1015,
      ]);
      recordTx(state, "submit_resnet_refute", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
      const allSubs = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [cid] })));
      const sid = allSubs[allSubs.length - 1].submission_id;

      const pTx = await writeWithFees(repA.client, jdgAddr, "judge_protocol_parity", [sid]);
      recordTx(state, "judge_parity_resnet_refute", "ReplicationJudge", "judge_protocol_parity", pTx.hash, pTx.ok);

      const subMid = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
      console.log("  ImageNetV2 parity:", subMid.parity_verdict);
      if (subMid.parity_verdict === "PARITY_MET") {
        const mTx = await writeWithFees(repA.client, jdgAddr, "judge_metric_integrity", [sid]);
        recordTx(state, "judge_metric_resnet_refute", "ReplicationJudge", "judge_metric_integrity", mTx.hash, mTx.ok);
      }

      await pollUntil(async () => {
        const b = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [cid] })));
        return b.status === "PAID";
      }, "waiting for finality-gated refutation payout on ImageNet bounty", 10, 8000);

      const subFinal = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
      const bal = Number(await repA.client.readContract({ address: escAddr, functionName: "get_balance", args: [repA.account.address] }));
      console.log("  ImageNetV2 final outcome:", subFinal.final_outcome, "Replicator A balance:", bal);
      state.scenarios.resnetRefutationDone = { claimId: cid, submissionId: sid, finalOutcome: subFinal.final_outcome, payoutCredited: bal };
      saveState(state);
    }
  }

  // Scenario 5: FlashAttention (arXiv 2205.14135v2) -> Stalled Fallback + Expired Bounty Refund + Sponsor Withdraw
  if (!state.scenarios.expiredFlowDone) {
    console.log("\n=== Scenario 5: Stalled Fallback & Expired Bounty Refund ===");
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "FlashAttention Exact IO-Aware Wall-Clock Speedup on BERT-large",
      "Systems / Kernels",
      URLS.flashAttnPaper,
      "BERT-large MLPerf 1.1 training time",
      "15% faster end-to-end training wall-clock time than MLPerf 1.1 record",
      "8x NVIDIA A100 80GB, fp16, exact attention without approximation",
      100,
      20,
    ]);
    recordTx(state, "register_flashattn_claim", "ClaimRegistry", "register_claim", r.hash, r.ok);
    const cid = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));

    const f = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid, 300, 30]);
    recordTx(state, "fund_flashattn_bounty", "ReplicationEscrow", "fund_bounty", f.hash, f.ok);

    const st = await writeWithFees(repA.client, escAddr, "stake_bond", [cid]);
    recordTx(state, "stake_bond_flashattn_stalled", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

    const subTx = await writeWithFees(repA.client, jdgAddr, "submit_replication", [
      cid,
      URLS.llmcRepo,
      "REPRODUCED",
      90,
    ]);
    recordTx(state, "submit_flashattn_stalled", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
    const allSubs = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [cid] })));
    const sid = allSubs[allSubs.length - 1].submission_id;

    const fbTx = await writeWithFees(sponsor.client, jdgAddr, "resolve_stalled_submission", [sid, 130]);
    recordTx(state, "resolve_stalled_fallback", "ReplicationJudge", "resolve_stalled_submission", fbTx.hash, fbTx.ok);

    const refTx = await writeWithFees(sponsor.client, escAddr, "refund_expired_bounty", [cid, 130]);
    recordTx(state, "refund_expired_bounty", "ReplicationEscrow", "refund_expired_bounty", refTx.hash, refTx.ok);

    const expTx = await writeWithFees(sponsor.client, regAddr, "mark_expired", [cid, 130]);
    recordTx(state, "mark_claim_expired", "ClaimRegistry", "mark_expired", expTx.hash, expTx.ok);

    const spBal = Number(await sponsor.client.readContract({ address: escAddr, functionName: "get_balance", args: [sponsor.account.address] }));
    const wSp = await writeWithFees(sponsor.client, escAddr, "withdraw", [spBal]);
    recordTx(state, "withdraw_sponsor_refund", "ReplicationEscrow", "withdraw", wSp.hash, wSp.ok, { amount: spBal });

    state.scenarios.expiredFlowDone = { claimId: cid, submissionId: sid, refundedToSponsor: spBal };
    saveState(state);
  }

  // Scenario 6: Live OPEN Claims for Interactive Users (llm.c + EleutherAI lm-evaluation-harness)
  if (!state.scenarios.openClaimDone) {
    console.log("\n=== Scenario 6: Open Live Claims for Interactive Users ===");
    const r1 = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "llm.c GPT-2 124M FineWeb-10B 90-Minute Training Run",
      "LLM Training",
      URLS.llmcRepo,
      "FineWeb-10B pretraining + full HellaSwag validation",
      "<= 90 minutes wall-clock time and >= 29.5% HellaSwag accuracy",
      "8x NVIDIA A100 80GB SXM, bf16 mixed precision, full FineWeb 10B tokens, full HellaSwag validation split",
      2000000000,
      1000,
    ]);
    recordTx(state, "register_llmc_open_claim", "ClaimRegistry", "register_claim", r1.hash, r1.ok);
    const cid1 = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const f1 = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid1, 650, 50]);
    recordTx(state, "fund_llmc_open_bounty", "ReplicationEscrow", "fund_bounty", f1.hash, f1.ok);

    const r2 = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "EleutherAI lm-evaluation-harness Standardized Zero-Shot Eval Parity",
      "Evaluation Frameworks",
      URLS.lmEvalRepo,
      "lm-eval standardized zero-shot benchmark reproducibility",
      "Reproducible zero-shot benchmark scores across vLLM and HuggingFace Transformers backends within 0.2% delta",
      "1x A100 80GB, fp16, EleutherAI lm-evaluation-harness pinned commit, zero-shot MMLU & HellaSwag",
      2000000000,
      1000,
    ]);
    recordTx(state, "register_lmeval_open_claim", "ClaimRegistry", "register_claim", r2.hash, r2.ok);
    const cid2 = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const f2 = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid2, 550, 45]);
    recordTx(state, "fund_lmeval_open_bounty", "ReplicationEscrow", "fund_bounty", f2.hash, f2.ok);

    state.scenarios.openClaimDone = { openClaimIds: [cid1, cid2] };
    saveState(state);
  }

  // Final live snapshot -> deploy/proof.json
  const claimsLive = JSON.parse(String(await deployer.client.readContract({ address: regAddr, functionName: "get_all_claims", args: [] })));
  const bountiesLive = JSON.parse(String(await deployer.client.readContract({ address: escAddr, functionName: "get_all_bounties", args: [] })));
  const submissionsLive = JSON.parse(String(await deployer.client.readContract({ address: jdgAddr, functionName: "get_all_submissions", args: [] })));

  const proof = {
    project: "Assay",
    network: "studionet",
    chainId: 61999,
    rpcUrl: STUDIONET_RPC,
    explorerUrl: STUDIONET_EXPLORER,
    runnerPin: RUNNER_PIN,
    generatedAt: new Date().toISOString(),
    contracts: {
      ClaimRegistry: { address: regAddr, explorerUrl: `${STUDIONET_EXPLORER}/address/${regAddr}` },
      ReplicationEscrow: { address: escAddr, explorerUrl: `${STUDIONET_EXPLORER}/address/${escAddr}` },
      ReplicationJudge: { address: jdgAddr, explorerUrl: `${STUDIONET_EXPLORER}/address/${jdgAddr}` },
    },
    accounts: state.accounts,
    scenarios: state.scenarios,
    transactions: state.txs,
    liveStateSnapshot: {
      claimCount: claimsLive.length,
      claims: claimsLive,
      bounties: bountiesLive,
      submissions: submissionsLive,
    },
  };

  fs.writeFileSync(PROOF_PATH, JSON.stringify(proof, null, 2));
  console.log(`\nDONE! Wrote live StudioNet proof manifest to ${PROOF_PATH}`);
}

main().catch((err) => {
  console.error("deploy_and_seed failed:", err);
  process.exit(1);
});
