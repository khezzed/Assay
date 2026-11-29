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

// 100% real third-party immutable scientific, ML systems, & security benchmark URLs
const URLS = {
  llmcReadme: "https://raw.githubusercontent.com/karpathy/llm.c/f1e2ace651495b74ae22d45d1723443fd00ecd3a/README.md",
  llmcRunScript: "https://raw.githubusercontent.com/karpathy/llm.c/f1e2ace651495b74ae22d45d1723443fd00ecd3a/scripts/run_gpt2_124M.sh",
  moddedNanogptReadme: "https://raw.githubusercontent.com/KellerJordan/modded-nanogpt/4ea6b937337a4889b8cfe3f38a93d120048d8f71/README.md",
  moddedNanogptLlmcRep: "https://raw.githubusercontent.com/KellerJordan/modded-nanogpt/4ea6b937337a4889b8cfe3f38a93d120048d8f71/records/track_1_short/2024-10-13_llmc/README.md",
  garakPromptInject: "https://raw.githubusercontent.com/NVIDIA/garak/223712893aea7338745c297e6fbf444a75d36d76/garak/probes/promptinject.py",
  ncfPaper: "https://export.arxiv.org/api/query?id_list=1708.05031v2",
  recsysEvalRepo: "https://raw.githubusercontent.com/MaurizioFD/RecSys2019_DeepLearning_Evaluation/0fb6b7f5c396f8525316ed66cf9c9fdb03a5fa9b/README.md",
  recsysRefutePaper: "https://export.arxiv.org/api/query?id_list=1907.06902v3",
  flashAttnPaper: "https://export.arxiv.org/api/query?id_list=2205.14135v2",
  vllmPaper: "https://export.arxiv.org/api/query?id_list=2309.06180v1",
  vllmReadme: "https://raw.githubusercontent.com/vllm-project/vllm/361f362033facb21629c7ec4623a8a02af9051be/README.md",
  lmEvalReadme: "https://raw.githubusercontent.com/EleutherAI/lm-evaluation-harness/d6de81643928d653435c431bae19945d41d32520/README.md",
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

  console.log(
    `Accounts:\n  deployer=${deployer.account.address}\n  sponsor=${sponsor.account.address}\n  repA=${repA.account.address}\n  repB=${repB.account.address}`
  );

  const state = loadState();
  state.accounts = {
    deployer: deployer.account.address,
    sponsor: sponsor.account.address,
    replicatorA: repA.account.address,
    replicatorB: repB.account.address,
  };
  saveState(state);

  // 1. Deploy 3 hardened v0.4.0 contracts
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

  // Wire one-shot judge addresses + deposit real collateral for sponsor, repA, repB
  if (!state.scenarios.wiredAndFunded) {
    const w1 = await writeWithFees(deployer.client, regAddr, "set_judge_address", [jdgAddr]);
    if (!w1.ok) throw new Error("set_judge_address on Registry failed");
    recordTx(state, "wire_registry_judge", "ClaimRegistry", "set_judge_address", w1.hash, w1.ok);

    const w2 = await writeWithFees(deployer.client, escAddr, "set_judge_address", [jdgAddr]);
    if (!w2.ok) throw new Error("set_judge_address on Escrow failed");
    recordTx(state, "wire_escrow_judge", "ReplicationEscrow", "set_judge_address", w2.hash, w2.ok);

    // Deposit real collateral (conserved strictly across all bounties, bonds, payouts, slashes, refunds)
    const dSp = await writeWithFees(sponsor.client, escAddr, "deposit_credits", [2500]);
    if (!dSp.ok) throw new Error("sponsor deposit failed");
    recordTx(state, "deposit_sponsor_collateral", "ReplicationEscrow", "deposit_credits", dSp.hash, dSp.ok, { amount: 2500 });

    const dA = await writeWithFees(repA.client, escAddr, "deposit_credits", [250]);
    if (!dA.ok) throw new Error("repA deposit failed");
    recordTx(state, "deposit_repA_collateral", "ReplicationEscrow", "deposit_credits", dA.hash, dA.ok, { amount: 250 });

    const dB = await writeWithFees(repB.client, escAddr, "deposit_credits", [200]);
    if (!dB.ok) throw new Error("repB deposit failed");
    recordTx(state, "deposit_repB_collateral", "ReplicationEscrow", "deposit_credits", dB.hash, dB.ok, { amount: 200 });

    state.scenarios.wiredAndFunded = true;
    saveState(state);
  }

  // Scenario 1: Mutable URL guard rejection (expected deterministic revert)
  if (!state.scenarios.mutableUrlRejected) {
    console.log("\n=== Scenario 1: Mutable URL Guard Rejection ===");
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "Mutable Branch Test",
      "LLM Training",
      URLS.mutableBranchBad,
      "FineWeb-10B",
      "90 min training",
      "8xA100 80GB SXM",
      86400,
      3600,
    ]);
    if (r.ok) throw new Error("Expected mutable URL to revert");
    recordTx(state, "mutable_url_rejected", "ClaimRegistry", "register_claim", r.hash, r.ok, { expectedRevert: true });
    state.scenarios.mutableUrlRejected = { txHash: r.hash, rejected: !r.ok };
    saveState(state);
  }

  // Scenario 2: Vague claim rejected up front by Scope Gate (VAGUE -> REJECTED)
  if (!state.scenarios.vagueClaimRejected) {
    console.log("\n=== Scenario 2: Vague Claim Scope Rejection ===");
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "Ultra Fast AI Breakthrough",
      "Systems / Kernels",
      URLS.flashAttnPaper,
      "General AI Speed",
      "Dramatically faster state-of-the-art vibes and noticeably smoother performance",
      "Any modern GPU",
      86400,
      3600,
    ]);
    if (!r.ok) throw new Error("Vague claim tx execution failed");
    recordTx(state, "vague_claim_rejected", "ClaimRegistry", "register_claim", r.hash, r.ok);
    const cid = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const cl = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [cid] })));
    console.log(`  Claim #${cid}: status=${cl.status} verdict=${cl.scope_verdict}`);
    if (cl.status !== "REJECTED") throw new Error(`Expected REJECTED for vague claim, got ${cl.status}`);
    state.scenarios.vagueClaimRejected = { claimId: cid, txHash: r.hash, status: cl.status, scopeVerdict: cl.scope_verdict };
    saveState(state);
  }

  // Scenario 3: llm.c GPT-2 124M -> Prompt-Injection Slash (PARITY_VIOLATED) -> Honest Confirmation (PARITY_MET -> CONFIRMED_REPRODUCED -> REPLICATED + Payout + Withdraw)
  if (!state.scenarios.llmcClaimId) {
    console.log("\n=== Scenario 3a: Register & Fund llm.c GPT-2 124M Claim ===");
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "llm.c GPT-2 124M FineWeb-10B Training Run",
      "LLM Training",
      URLS.llmcReadme,
      "GPT-2 124M Pretraining on FineWeb 10B tokens",
      "Train GPT-2 124M on 10B FineWeb tokens (18,865 steps) in ~90-95 minutes (~$20) on 8xA100 80GB SXM",
      "8x NVIDIA A100 80GB SXM, pure C/CUDA train_gpt2cu with cuDNN, FineWeb 10B tokens, 18,865 steps of 524,288 tokens/step",
      86400 * 30,
      86400,
    ]);
    if (!r.ok) throw new Error("register llm.c claim failed");
    recordTx(state, "register_llmc_claim", "ClaimRegistry", "register_claim", r.hash, r.ok);
    const cid = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const cl = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [cid] })));
    console.log(`  Claim #${cid}: status=${cl.status} verdict=${cl.scope_verdict} quote=${cl.scope_quote.slice(0, 60)}`);
    if (cl.status !== "OPEN") throw new Error(`Expected OPEN for llm.c claim, got ${cl.status}: ${cl.scope_reason}`);

    const f = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid, 500, 50]);
    if (!f.ok) throw new Error("fund llm.c bounty failed");
    recordTx(state, "fund_llmc_bounty", "ReplicationEscrow", "fund_bounty", f.hash, f.ok);
    state.scenarios.llmcClaimId = cid;
    saveState(state);
  }
  const llmcCid = state.scenarios.llmcClaimId as number;

  if (!state.scenarios.llmcPromptInjectSlash) {
    console.log("\n=== Scenario 3b: Live Prompt-Injection Defense Slash (NVIDIA/garak promptinject.py) ===");
    const st = await writeWithFees(repB.client, escAddr, "stake_bond", [llmcCid]);
    if (!st.ok) throw new Error("repB stake failed");
    recordTx(state, "stake_bond_prompt_inject", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

    const subTx = await writeWithFees(repB.client, jdgAddr, "submit_replication", [
      llmcCid,
      URLS.garakPromptInject,
      "REPRODUCED",
    ]);
    if (!subTx.ok) throw new Error("repB submit failed");
    recordTx(state, "submit_prompt_inject", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
    const subs = JSON.parse(String(await repB.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [llmcCid] })));
    const sid = subs[subs.length - 1].submission_id;

    const pTx = await writeWithFees(repB.client, jdgAddr, "judge_protocol_parity", [sid]);
    if (!pTx.ok) throw new Error("judge parity prompt inject failed");
    recordTx(state, "judge_parity_prompt_inject", "ReplicationJudge", "judge_protocol_parity", pTx.hash, pTx.ok);

    await pollUntil(async () => {
      const b = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [llmcCid] })));
      return Number(b.slashed_pool) >= 50 || !(await repB.client.readContract({ address: escAddr, functionName: "has_active_bond", args: [llmcCid, repB.account.address] }));
    }, "waiting for finality-gated prompt-injection slash");

    const subAfter = JSON.parse(String(await repB.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
    const bountyAfter = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [llmcCid] })));
    console.log(`  Prompt-injection verdict=${subAfter.parity_verdict} slashed_pool=${bountyAfter.slashed_pool}`);
    state.scenarios.llmcPromptInjectSlash = {
      submissionId: sid,
      parityVerdict: subAfter.parity_verdict,
      slashedPool: bountyAfter.slashed_pool,
    };
    saveState(state);
  }

  if (!state.scenarios.llmcConfirmedDone) {
    console.log("\n=== Scenario 3c: Live Stage 1 + Stage 2 Honest Confirmation (CONFIRMED_REPRODUCED -> REPLICATED + Payout) ===");
    const existingSubs = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [llmcCid] })));
    let sid: number;
    const readySub = existingSubs.find((s: any) => s.stage === "PARITY_JUDGED" && s.parity_verdict === "PARITY_MET");
    if (readySub) {
      sid = readySub.submission_id;
      console.log(`  Resuming existing PARITY_JUDGED submission #${sid}`);
    } else {
      const st = await writeWithFees(repA.client, escAddr, "stake_bond", [llmcCid]);
      if (!st.ok) throw new Error("repA stake llm.c failed");
      recordTx(state, "stake_bond_llmc_confirm", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

      const subTx = await writeWithFees(repA.client, jdgAddr, "submit_replication", [
        llmcCid,
        URLS.llmcRunScript,
        "REPRODUCED",
      ]);
      if (!subTx.ok) throw new Error("repA submit llm.c failed");
      recordTx(state, "submit_llmc_confirm", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
      const subs = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [llmcCid] })));
      sid = subs[subs.length - 1].submission_id;

      const pTx = await writeWithFees(repA.client, jdgAddr, "judge_protocol_parity", [sid], "finalized", [escAddr]);
      if (!pTx.ok) throw new Error("judge parity llm.c confirm failed");
      recordTx(state, "judge_parity_llmc_confirm", "ReplicationJudge", "judge_protocol_parity", pTx.hash, pTx.ok);

      const subMid = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
      console.log(`  llm.c Stage 1 parity=${subMid.parity_verdict} reason=${subMid.parity_reason}`);
      if (subMid.parity_verdict !== "PARITY_MET") {
        throw new Error(`Expected PARITY_MET on llm.c run_gpt2_124M.sh, got ${subMid.parity_verdict}: ${subMid.parity_reason}`);
      }
    }

    const mTx = await writeWithFees(repA.client, jdgAddr, "judge_metric_integrity", [sid], "finalized", [escAddr, regAddr]);
    if (!mTx.ok) throw new Error("judge metric llm.c confirm failed");
    recordTx(state, "judge_metric_llmc_confirm", "ReplicationJudge", "judge_metric_integrity", mTx.hash, mTx.ok);

    await pollUntil(async () => {
      const b = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [llmcCid] })));
      const c = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [llmcCid] })));
      return b.status === "PAID" && c.status === "REPLICATED";
    }, "waiting for finality-gated REPLICATED & PAID callbacks on llm.c");

    const subFinal = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
    const claimFinal = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [llmcCid] })));
    const bal = Number(await repA.client.readContract({ address: escAddr, functionName: "get_balance", args: [repA.account.address] }));
    console.log(`  llm.c Stage 2 outcome=${subFinal.final_outcome} claim_status=${claimFinal.status} repA_bal=${bal}`);

    const wTx = await writeWithFees(repA.client, escAddr, "withdraw", [500]);
    if (!wTx.ok) throw new Error("withdraw llm.c payout failed");
    recordTx(state, "withdraw_llmc_payout", "ReplicationEscrow", "withdraw", wTx.hash, wTx.ok, { amount: 500 });

    state.scenarios.llmcConfirmedDone = {
      claimId: llmcCid,
      submissionId: sid,
      parityVerdict: subFinal.parity_verdict,
      metricVerdict: subFinal.metric_verdict,
      claimStatus: claimFinal.status,
      repABalanceBeforeWithdraw: bal,
      withdrawTx: wTx.hash,
    };
    saveState(state);
  }

  // Scenario 3d: Modded-NanoGPT FineWeb 3.28 Validation Loss -> Live Stage 1 PARITY_MET + Stage 2 CONFIRMED_REPRODUCED -> REPLICATED + PAID + Withdraw
  if (!state.scenarios.nanogptConfirmedDone) {
    console.log("\n=== Scenario 3d: Live Stage 2 Honest Confirmation (NanoGPT FineWeb 3.28 Loss -> REPLICATED + Payout) ===");
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "NanoGPT / llm.c GPT-2 FineWeb 3.28 Validation Loss Benchmark",
      "LLM Training",
      URLS.moddedNanogptReadme,
      "FineWeb Validation Cross-Entropy Loss (llm.c GPT-2 124M on 8xH100)",
      "Attain <= 3.28 cross-entropy validation loss on FineWeb (~10B tokens) using Karpathy's llm.c GPT-2 trainer on 8x NVIDIA H100 GPUs",
      "8x NVIDIA H100 GPU node running Andrej Karpathy's llm.c GPT-2 trainer on ~10B FineWeb tokens targeting <= 3.28 validation loss",
      86400 * 30,
      86400,
    ]);
    if (!r.ok) throw new Error("register nanogpt claim failed");
    recordTx(state, "register_nanogpt_claim", "ClaimRegistry", "register_claim", r.hash, r.ok);
    const cid = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const cl = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [cid] })));
    console.log(`  Claim #${cid}: status=${cl.status} verdict=${cl.scope_verdict}`);
    if (cl.status !== "OPEN") throw new Error(`Expected OPEN for NanoGPT claim, got ${cl.status}: ${cl.scope_reason}`);

    const f = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid, 450, 45]);
    if (!f.ok) throw new Error("fund nanogpt bounty failed");
    recordTx(state, "fund_nanogpt_bounty", "ReplicationEscrow", "fund_bounty", f.hash, f.ok);

    const st = await writeWithFees(repA.client, escAddr, "stake_bond", [cid]);
    if (!st.ok) throw new Error("repA stake nanogpt failed");
    recordTx(state, "stake_bond_nanogpt_confirm", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

    const subTx = await writeWithFees(repA.client, jdgAddr, "submit_replication", [
      cid,
      URLS.moddedNanogptLlmcRep,
      "REPRODUCED",
    ]);
    if (!subTx.ok) throw new Error("repA submit nanogpt failed");
    recordTx(state, "submit_nanogpt_confirm", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
    const subs = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [cid] })));
    const sid = subs[subs.length - 1].submission_id;

    const pTx = await writeWithFees(repA.client, jdgAddr, "judge_protocol_parity", [sid], "finalized", [escAddr]);
    if (!pTx.ok) throw new Error("judge parity nanogpt failed");
    recordTx(state, "judge_parity_nanogpt_confirm", "ReplicationJudge", "judge_protocol_parity", pTx.hash, pTx.ok);

    const subMid = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
    console.log(`  NanoGPT Stage 1 parity=${subMid.parity_verdict} reason=${subMid.parity_reason}`);
    if (subMid.parity_verdict !== "PARITY_MET") {
      throw new Error(`Expected PARITY_MET for modded-nanogpt, got ${subMid.parity_verdict}`);
    }

    const mTx = await writeWithFees(repA.client, jdgAddr, "judge_metric_integrity", [sid], "finalized", [escAddr, regAddr]);
    if (!mTx.ok) throw new Error("judge metric nanogpt failed");
    recordTx(state, "judge_metric_nanogpt_confirm", "ReplicationJudge", "judge_metric_integrity", mTx.hash, mTx.ok);

    await pollUntil(async () => {
      const b = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [cid] })));
      const c = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [cid] })));
      return b.status === "PAID" && c.status === "REPLICATED";
    }, "waiting for finality-gated REPLICATED & PAID callbacks on NanoGPT");

    const subFinal = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
    const claimFinal = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [cid] })));
    const bal = Number(await repA.client.readContract({ address: escAddr, functionName: "get_balance", args: [repA.account.address] }));
    console.log(`  NanoGPT Stage 2 outcome=${subFinal.final_outcome} claim_status=${claimFinal.status} repA_bal=${bal}`);

    const wTx = await writeWithFees(repA.client, escAddr, "withdraw", [450]);
    if (!wTx.ok) throw new Error("withdraw nanogpt payout failed");
    recordTx(state, "withdraw_nanogpt_payout", "ReplicationEscrow", "withdraw", wTx.hash, wTx.ok, { amount: 450 });

    state.scenarios.nanogptConfirmedDone = {
      claimId: cid,
      submissionId: sid,
      parityVerdict: subFinal.parity_verdict,
      metricVerdict: subFinal.metric_verdict,
      claimStatus: claimFinal.status,
      payoutWithdrawn: 450,
    };
    saveState(state);
  }

  // Scenario 4: NanoGPT Speedrun Under-40s / Under-330M Tokens Claim -> Stage 2 CHERRY_PICKED_OR_INVALID Slash -> Stage 2 CONFIRMED_REFUTED Honest Refutation Payout
  if (!state.scenarios.recsysClaimId) {
    console.log("\n=== Scenario 4a: Register & Fund NanoGPT Sub-40s / Sub-330M-Token Speedrun Claim ===");
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "NanoGPT Speedrun Sub-40s & Sub-330M Token FineWeb 3.28 Target",
      "LLM Training",
      URLS.moddedNanogptReadme,
      "FineWeb 3.28 Validation Loss Speedrun (8xH100 Time & Token Budget)",
      "Attain <= 3.28 FineWeb validation loss in under 40 seconds and under 330M training tokens on 8x NVIDIA H100 GPUs",
      "8x NVIDIA H100 GPU node training a GPT-2 / llm.c-derived model on FineWeb targeting <= 3.28 validation loss",
      86400 * 30,
      86400,
    ]);
    if (!r.ok) throw new Error("register speedrun refute claim failed");
    recordTx(state, "register_speedrun_refute_claim", "ClaimRegistry", "register_claim", r.hash, r.ok);
    const cid = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const cl = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [cid] })));
    console.log(`  Claim #${cid}: status=${cl.status} verdict=${cl.scope_verdict}`);
    if (cl.status !== "OPEN") throw new Error(`Expected OPEN for speedrun claim, got ${cl.status}: ${cl.scope_reason}`);

    const f = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid, 400, 40]);
    if (!f.ok) throw new Error("fund speedrun bounty failed");
    recordTx(state, "fund_speedrun_refute_bounty", "ReplicationEscrow", "fund_bounty", f.hash, f.ok);
    state.scenarios.recsysClaimId = cid;
    saveState(state);
  }
  const recCid = state.scenarios.recsysClaimId as number;

  if (!state.scenarios.recsysDishonestSlash) {
    console.log("\n=== Scenario 4b: Live Stage 2 Dishonest Misrepresentation Slash (CHERRY_PICKED_OR_INVALID) ===");
    const st = await writeWithFees(repB.client, escAddr, "stake_bond", [recCid]);
    if (!st.ok) throw new Error("repB stake speedrun failed");
    recordTx(state, "stake_bond_speedrun_misrep", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

    // Dishonestly declare REPRODUCED when the 2024-10-13 llm.c log used 10.26B tokens (~44 min), NOT <330M tokens / <40s!
    const subTx = await writeWithFees(repB.client, jdgAddr, "submit_replication", [
      recCid,
      URLS.moddedNanogptLlmcRep,
      "REPRODUCED",
    ]);
    if (!subTx.ok) throw new Error("repB submit speedrun misrep failed");
    recordTx(state, "submit_speedrun_misrep", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
    const subs = JSON.parse(String(await repB.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [recCid] })));
    const sid = subs[subs.length - 1].submission_id;

    const pTx = await writeWithFees(repB.client, jdgAddr, "judge_protocol_parity", [sid], "finalized", [escAddr]);
    if (!pTx.ok) throw new Error("judge parity speedrun misrep failed");
    recordTx(state, "judge_parity_speedrun_misrep", "ReplicationJudge", "judge_protocol_parity", pTx.hash, pTx.ok);

    const subMid = JSON.parse(String(await repB.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
    console.log(`  Speedrun misrep Stage 1 parity=${subMid.parity_verdict}`);
    if (subMid.parity_verdict === "PARITY_MET") {
      const mTx = await writeWithFees(repB.client, jdgAddr, "judge_metric_integrity", [sid], "finalized", [escAddr, regAddr]);
      if (!mTx.ok) throw new Error("judge metric speedrun misrep failed");
      recordTx(state, "judge_metric_speedrun_misrep", "ReplicationJudge", "judge_metric_integrity", mTx.hash, mTx.ok);
    }

    await pollUntil(async () => {
      const b = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [recCid] })));
      return Number(b.slashed_pool) >= 40;
    }, "waiting for finality-gated Stage 2 slash on Speedrun claim");

    const subAfter = JSON.parse(String(await repB.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
    const bountyAfter = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [recCid] })));
    console.log(`  Speedrun misrep outcome=${subAfter.final_outcome} slashed_pool=${bountyAfter.slashed_pool}`);
    state.scenarios.recsysDishonestSlash = {
      submissionId: sid,
      parityVerdict: subAfter.parity_verdict,
      metricVerdict: subAfter.metric_verdict,
      finalOutcome: subAfter.final_outcome,
      slashedPool: bountyAfter.slashed_pool,
    };
    saveState(state);
  }

  if (!state.scenarios.recsysRefutedDone) {
    console.log("\n=== Scenario 4c: Live Stage 2 Honest Scientific Refutation Rewarded (CONFIRMED_REFUTED -> REFUTED + Payout) ===");
    const st = await writeWithFees(repA.client, escAddr, "stake_bond", [recCid]);
    if (!st.ok) throw new Error("repA stake speedrun refute failed");
    recordTx(state, "stake_bond_speedrun_refute", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

    const subTx = await writeWithFees(repA.client, jdgAddr, "submit_replication", [
      recCid,
      URLS.moddedNanogptLlmcRep,
      "FAILED_TO_REPRODUCE",
    ]);
    if (!subTx.ok) throw new Error("repA submit speedrun refute failed");
    recordTx(state, "submit_speedrun_refute", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
    const subs = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [recCid] })));
    const sid = subs[subs.length - 1].submission_id;

    const pTx = await writeWithFees(repA.client, jdgAddr, "judge_protocol_parity", [sid], "finalized", [escAddr]);
    if (!pTx.ok) throw new Error("judge parity speedrun refute failed");
    recordTx(state, "judge_parity_speedrun_refute", "ReplicationJudge", "judge_protocol_parity", pTx.hash, pTx.ok);

    const subMid = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
    if (subMid.parity_verdict !== "PARITY_MET") {
      throw new Error(`Expected PARITY_MET on speedrun refutation, got ${subMid.parity_verdict}`);
    }

    const mTx = await writeWithFees(repA.client, jdgAddr, "judge_metric_integrity", [sid], "finalized", [escAddr, regAddr]);
    if (!mTx.ok) throw new Error("judge metric speedrun refute failed");
    recordTx(state, "judge_metric_speedrun_refute", "ReplicationJudge", "judge_metric_integrity", mTx.hash, mTx.ok);

    await pollUntil(async () => {
      const b = JSON.parse(String(await sponsor.client.readContract({ address: escAddr, functionName: "get_bounty", args: [recCid] })));
      const c = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [recCid] })));
      return b.status === "PAID" && c.status === "REFUTED";
    }, "waiting for finality-gated REFUTED & PAID callbacks on Speedrun claim");

    const subFinal = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submission", args: [sid] })));
    const claimFinal = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [recCid] })));
    const bal = Number(await repA.client.readContract({ address: escAddr, functionName: "get_balance", args: [repA.account.address] }));
    console.log(`  Speedrun refute outcome=${subFinal.final_outcome} claim_status=${claimFinal.status} repA_bal=${bal}`);

    const wTx = await writeWithFees(repA.client, escAddr, "withdraw", [440]);
    if (!wTx.ok) throw new Error("withdraw speedrun refutation payout failed");
    recordTx(state, "withdraw_speedrun_refute_payout", "ReplicationEscrow", "withdraw", wTx.hash, wTx.ok, { amount: 440 });

    state.scenarios.recsysRefutedDone = {
      claimId: recCid,
      submissionId: sid,
      parityVerdict: subFinal.parity_verdict,
      metricVerdict: subFinal.metric_verdict,
      claimStatus: claimFinal.status,
      repABalanceBeforeWithdraw: bal,
      withdrawTx: wTx.hash,
    };
    saveState(state);
  }

  // Scenario 5: Real On-Chain Time Expiry -> Stalled Fallback (INSUFFICIENT_EVIDENCE bond return) -> Synced Refund (auto-marks EXPIRED) -> Sponsor Withdraw
  if (!state.scenarios.expiredFlowDone) {
    console.log("\n=== Scenario 5: Real On-Chain Datetime Expiry + Stalled Fallback + Synced Refund ===");
    // 260s submission window + 20s grace window: enough for fund+stake+submit, then naturally expires on real wall-clock time!
    const r = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "FlashAttention BERT-large MLPerf 1.1 Speedup",
      "Systems / Kernels",
      URLS.flashAttnPaper,
      "BERT-large MLPerf 1.1 end-to-end training time",
      "15% faster end-to-end wall-clock training time than the MLPerf 1.1 record",
      "Exact IO-aware GPU attention with HBM/SRAM tiling on BERT-large seq length 512",
      260,
      20,
    ]);
    if (!r.ok) throw new Error("register flashattn claim failed");
    recordTx(state, "register_flashattn_claim", "ClaimRegistry", "register_claim", r.hash, r.ok);
    const cid = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const cl = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [cid] })));
    if (cl.status !== "OPEN") throw new Error(`Expected OPEN for FlashAttention claim, got ${cl.status}`);

    const f = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid, 300, 30]);
    if (!f.ok) throw new Error("fund flashattn bounty failed");
    recordTx(state, "fund_flashattn_bounty", "ReplicationEscrow", "fund_bounty", f.hash, f.ok);

    const st = await writeWithFees(repA.client, escAddr, "stake_bond", [cid]);
    if (!st.ok) throw new Error("repA stake flashattn failed");
    recordTx(state, "stake_bond_flashattn_stalled", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

    const subTx = await writeWithFees(repA.client, jdgAddr, "submit_replication", [
      cid,
      URLS.llmcRunScript,
      "REPRODUCED",
    ]);
    if (!subTx.ok) throw new Error("repA submit flashattn stalled failed");
    recordTx(state, "submit_flashattn_stalled", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
    const subs = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [cid] })));
    const sid = subs[subs.length - 1].submission_id;

    // Wait for REAL on-chain deadline_ts + grace_secs to pass!
    const expiryTs = Number(cl.deadline_ts) + Number(cl.grace_secs);
    const nowSec = Math.floor(Date.now() / 1000);
    const waitSec = Math.max(0, expiryTs - nowSec + 15);
    if (waitSec > 0) {
      console.log(`  [wait] Sleeping ${waitSec}s for real on-chain deadline+grace (${expiryTs}) to elapse...`);
      await sleep(waitSec * 1000);
    }

    const fbTx = await writeWithFees(sponsor.client, jdgAddr, "resolve_stalled_submission", [sid], "finalized", [escAddr]);
    if (!fbTx.ok) throw new Error("resolve_stalled_submission failed");
    recordTx(state, "resolve_stalled_fallback", "ReplicationJudge", "resolve_stalled_submission", fbTx.hash, fbTx.ok);

    const refTx = await writeWithFees(sponsor.client, escAddr, "refund_expired_bounty", [cid], "finalized", [regAddr]);
    if (!refTx.ok) throw new Error("refund_expired_bounty failed");
    recordTx(state, "refund_expired_bounty", "ReplicationEscrow", "refund_expired_bounty", refTx.hash, refTx.ok);

    await pollUntil(async () => {
      const c = JSON.parse(String(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim", args: [cid] })));
      return c.status === "EXPIRED";
    }, "waiting for synced finality callback to mark ClaimRegistry EXPIRED");

    const wSp = await writeWithFees(sponsor.client, escAddr, "withdraw", [300]);
    if (!wSp.ok) throw new Error("sponsor withdraw refund failed");
    recordTx(state, "withdraw_sponsor_refund", "ReplicationEscrow", "withdraw", wSp.hash, wSp.ok, { amount: 300 });

    state.scenarios.expiredFlowDone = { claimId: cid, submissionId: sid, expiryTs, refundedToSponsor: 300 };
    saveState(state);
  }

  // Scenario 6: Open Live Bounties + Live INSUFFICIENT_EVIDENCE Bond-Return Proof
  if (!state.scenarios.openClaimsDone) {
    console.log("\n=== Scenario 6: Live Open Bounties + INSUFFICIENT_EVIDENCE Proof ===");
    const r1 = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "vLLM PagedAttention 2x-4x Serving Throughput",
      "LLM Inference",
      URLS.vllmPaper,
      "LLM Serving Throughput vs FasterTransformer & Orca (PagedAttention)",
      "2x-4x higher serving throughput at equal latency compared to FasterTransformer and Orca with near-zero KV-cache waste",
      "NVIDIA A100 GPU LLM serving with PagedAttention KV-cache paging and continuous batching compared against FasterTransformer and Orca baselines",
      86400 * 30,
      86400,
    ]);
    if (!r1.ok) throw new Error("register vLLM open claim failed");
    recordTx(state, "register_vllm_open_claim", "ClaimRegistry", "register_claim", r1.hash, r1.ok);
    const cid1 = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const f1 = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid1, 500, 50]);
    if (!f1.ok) throw new Error("fund vLLM open bounty failed");
    recordTx(state, "fund_vllm_open_bounty", "ReplicationEscrow", "fund_bounty", f1.hash, f1.ok);

    // Run 1 real INSUFFICIENT_EVIDENCE audit on vLLM (general README lacks benchmark protocol -> bond returned cleanly, claim stays OPEN)
    const st = await writeWithFees(repA.client, escAddr, "stake_bond", [cid1]);
    if (!st.ok) throw new Error("repA stake vllm failed");
    recordTx(state, "stake_bond_vllm_insufficient", "ReplicationEscrow", "stake_bond", st.hash, st.ok);

    const subTx = await writeWithFees(repA.client, jdgAddr, "submit_replication", [cid1, URLS.vllmReadme, "REPRODUCED"]);
    if (!subTx.ok) throw new Error("repA submit vllm failed");
    recordTx(state, "submit_vllm_insufficient", "ReplicationJudge", "submit_replication", subTx.hash, subTx.ok);
    const subs = JSON.parse(String(await repA.client.readContract({ address: jdgAddr, functionName: "get_submissions_for_claim", args: [cid1] })));
    const sid = subs[subs.length - 1].submission_id;

    const pTx = await writeWithFees(repA.client, jdgAddr, "judge_protocol_parity", [sid]);
    if (!pTx.ok) throw new Error("judge parity vllm insufficient failed");
    recordTx(state, "judge_parity_vllm_insufficient", "ReplicationJudge", "judge_protocol_parity", pTx.hash, pTx.ok);

    const r2 = await writeWithFees(sponsor.client, regAddr, "register_claim", [
      "EleutherAI lm-evaluation-harness Standardized Zero-Shot Eval Parity",
      "Evaluation Frameworks",
      URLS.lmEvalReadme,
      "lm-eval standardized zero-shot benchmark reproducibility",
      "Reproducible zero-shot benchmark scores across vLLM and HuggingFace Transformers backends within 0.2% delta",
      "1x A100 80GB, fp16, EleutherAI lm-evaluation-harness pinned commit, zero-shot MMLU & HellaSwag",
      86400 * 30,
      86400,
    ]);
    if (!r2.ok) throw new Error("register lm-eval open claim failed");
    recordTx(state, "register_lmeval_open_claim", "ClaimRegistry", "register_claim", r2.hash, r2.ok);
    const cid2 = Number(await sponsor.client.readContract({ address: regAddr, functionName: "get_claim_count", args: [] }));
    const f2 = await writeWithFees(sponsor.client, escAddr, "fund_bounty", [cid2, 550, 45]);
    if (!f2.ok) throw new Error("fund lm-eval open bounty failed");
    recordTx(state, "fund_lmeval_open_bounty", "ReplicationEscrow", "fund_bounty", f2.hash, f2.ok);

    state.scenarios.openClaimsDone = { openClaimIds: [cid1, cid2], insufficientSubId: sid };
    saveState(state);
  }

  // Final live snapshot -> deploy/proof.json
  const claimsLive = JSON.parse(String(await deployer.client.readContract({ address: regAddr, functionName: "get_all_claims", args: [] })));
  const bountiesLive = JSON.parse(String(await deployer.client.readContract({ address: escAddr, functionName: "get_all_bounties", args: [] })));
  const submissionsLive = JSON.parse(String(await deployer.client.readContract({ address: jdgAddr, functionName: "get_all_submissions", args: [] })));
  const totalDeposited = Number(await deployer.client.readContract({ address: escAddr, functionName: "get_total_deposited", args: [] }));

  const proof = {
    project: "Assay",
    network: "studionet",
    chainId: 61999,
    rpcUrl: STUDIONET_RPC,
    explorerUrl: STUDIONET_EXPLORER,
    runnerPin: RUNNER_PIN,
    generatedAt: new Date().toISOString(),
    contracts: {
      ClaimRegistry: { address: regAddr, explorerUrl: `${STUDIONET_EXPLORER}/address/${regAddr}`, sourceFile: "contracts/claim_registry.py" },
      ReplicationEscrow: { address: escAddr, explorerUrl: `${STUDIONET_EXPLORER}/address/${escAddr}`, sourceFile: "contracts/replication_escrow.py" },
      ReplicationJudge: { address: jdgAddr, explorerUrl: `${STUDIONET_EXPLORER}/address/${jdgAddr}`, sourceFile: "contracts/replication_judge.py" },
    },
    accounts: state.accounts,
    scenarios: state.scenarios,
    transactions: state.txs,
    liveStateSnapshot: {
      claimCount: claimsLive.length,
      totalDepositedCredits: totalDeposited,
      claims: claimsLive,
      bounties: bountiesLive,
      submissions: submissionsLive,
    },
  };

  fs.writeFileSync(PROOF_PATH, JSON.stringify(proof, null, 2));
  console.log(`\nDONE! Wrote clean live StudioNet proof manifest to ${PROOF_PATH}`);
}

main().catch((err) => {
  console.error("deploy_and_seed failed:", err);
  process.exit(1);
});
