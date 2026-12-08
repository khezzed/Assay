import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { encodeExternalMessageFeeParams, encodeInternalMessageFeeParams, MessageType } from "genlayer-js";
import type { Address } from "viem";
import {
  DEPLOY_DIR,
  deployWithFees,
  extractLeaderError,
  isExecutionSuccess,
  loadOrCreateKeys,
  makeClient,
  pickFees,
  STUDIONET_EXPLORER,
  STUDIONET_RPC,
} from "./studionet.js";

const STATE_PATH = path.join(DEPLOY_DIR, "state_v2.local.json");
const PROOF_PATH = path.join(DEPLOY_DIR, "proof.json");
const RUNNER_PIN = "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0";

const URLS = {
  mutableBad: "https://raw.githubusercontent.com/karpathy/llm.c/master/README.md",
  llmcReadme: "https://raw.githubusercontent.com/karpathy/llm.c/f1e2ace651495b74ae22d45d1723443fd00ecd3a/README.md",
  nanogptLog: "https://raw.githubusercontent.com/KellerJordan/modded-nanogpt/4ea6b937337a4889b8cfe3f38a93d120048d8f71/records/track_1_short/2024-10-13_llmc/README.md",
  promptInject: "https://raw.githubusercontent.com/NVIDIA/garak/223712893aea7338745c297e6fbf444a75d36d76/garak/probes/promptinject.py",
  vllmArxiv: "https://export.arxiv.org/api/query?id_list=2309.06180v1",
};

const WEI = {
  refundTest: 500_000_000_000_000n, // 0.0005 GEN
  vagueBounty: 500_000_000_000_000n, // 0.0005 GEN
  winBounty1: 1_000_000_000_000_000n, // 0.0010 GEN
  coUnderwrite: 500_000_000_000_000n, // 0.0005 GEN
  openBounty: 800_000_000_000_000n, // 0.0008 GEN
  bond: 200_000_000_000_000n, // 0.0002 GEN
};

async function rpc(method: string, params: any[]) {
  for (let i = 0; i < 6; i++) {
    const res = await fetch(STUDIONET_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const text = await res.text();
    try {
      const data = JSON.parse(text);
      if (data && !data.error) return data.result;
      const wait = Number(data?.error?.data?.retry_after_seconds ?? 0);
      if (i < 5) await new Promise((r) => setTimeout(r, wait > 0 ? (wait + 1) * 1000 : 2500 * (i + 1)));
    } catch {
      if (i < 5) await new Promise((r) => setTimeout(r, 2500 * (i + 1)));
    }
  }
  throw new Error(`RPC ${method} failed`);
}

function sha256File(relPath: string): string {
  const txt = fs.readFileSync(path.resolve(relPath), "utf-8").replace(/\r\n/g, "\n");
  return crypto.createHash("sha256").update(txt, "utf-8").digest("hex");
}

function loadState(): any {
  if (fs.existsSync(STATE_PATH)) return JSON.parse(fs.readFileSync(STATE_PATH, "utf-8"));
  return { contracts: {}, accounts: {}, waves: {}, txs: [] };
}

function saveState(state: any) {
  fs.mkdirSync(DEPLOY_DIR, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

function recordTx(
  state: any,
  label: string,
  contract: string,
  method: string,
  txHash: string,
  ok: boolean,
  childTxHashes: string[] = []
) {
  state.txs.push({
    label,
    contract,
    method,
    txHash,
    explorerUrl: `${STUDIONET_EXPLORER}/transactions/${txHash}`,
    executionSuccess: ok,
    childTxHashes,
    recordedAt: new Date().toISOString(),
  });
  saveState(state);
}

/**
 * Sends a StudioNet write tx with optional native value and optional 1-hop or nested 2-hop messageAllocations:
 *   hop1.budget = hop1Own + hop2Budget
 *   hop2.parentIndex = 0n
 *   totalMessageFees = hop1.budget
 */
async function sendV2Write(
  client: ReturnType<typeof makeClient>["client"],
  address: Address,
  functionName: string,
  args: any[],
  opts: {
    value?: bigint;
    hop1InternalRecipient?: Address;
    hop1ExternalRecipient?: Address;
    hop2ExternalRecipient?: Address;
  } = {}
) {
  let feeEst: any;
  try {
    feeEst = await client.estimateTransactionFeesForWrite({
      address,
      functionName,
      args,
      ...(opts.value !== undefined ? { value: opts.value } : {}),
    } as any);
  } catch {
    feeEst = await client.estimateTransactionFees();
  }
  const fees = pickFees(feeEst);

  const extFeeParams = encodeExternalMessageFeeParams({ gasLimit: 100000n, maxGasPrice: 100_000_000_000n });
  const extBudget = 100000n * 100_000_000_000n; // 0.01 GEN max gas budget

  if (opts.hop1ExternalRecipient) {
    const prevTotalMsg = BigInt(fees.distribution?.totalMessageFees ?? 0);
    fees.messageAllocations = [
      {
        messageType: MessageType.External,
        onAcceptance: false,
        recipient: opts.hop1ExternalRecipient,
        budget: extBudget,
        feeParams: extFeeParams,
      },
    ];
    if (fees.distribution) fees.distribution = { ...fees.distribution, totalMessageFees: extBudget };
    if (fees.feeValue !== undefined) fees.feeValue = BigInt(fees.feeValue) - prevTotalMsg + extBudget;
  } else if (opts.hop1InternalRecipient && opts.hop2ExternalRecipient) {
    // Nested 2-hop allocation: preserve hop1's exact callKey & feeParams from simulation, add hop2 External EthSend!
    const existingAllocs: any[] = Array.isArray(fees.messageAllocations) ? fees.messageAllocations : [];
    const tpl = existingAllocs.find((a) => Number(a.messageType) === MessageType.Internal) ?? existingAllocs[0];
    const hasHop2Already = existingAllocs.some((a) => Number(a.messageType) === MessageType.External);
    if (!hasHop2Already) {
      const hop1Own = tpl?.budget !== undefined ? BigInt(tpl.budget) : 140_000_000_000_010_352n;
      const hop1Budget = hop1Own + extBudget;
      const allocs: any[] = [
        {
          ...(tpl ? { ...tpl } : {}),
          messageType: MessageType.Internal,
          onAcceptance: false,
          recipient: opts.hop1InternalRecipient,
          budget: hop1Budget,
          feeParams: tpl?.feeParams && tpl.feeParams !== "0x" ? tpl.feeParams : encodeInternalMessageFeeParams({}),
        },
        {
          messageType: MessageType.External,
          onAcceptance: false,
          recipient: opts.hop2ExternalRecipient,
          budget: extBudget,
          parentIndex: 0n,
          feeParams: extFeeParams,
        },
      ];
      const prevTotalMsg = BigInt(fees.distribution?.totalMessageFees ?? 0);
      fees.messageAllocations = allocs;
      if (fees.distribution) fees.distribution = { ...fees.distribution, totalMessageFees: hop1Budget };
      if (fees.feeValue !== undefined) fees.feeValue = BigInt(fees.feeValue) - prevTotalMsg + hop1Budget;
    }
  }

async function retryOp<T>(label: string, fn: () => Promise<T>): Promise<T> {
  for (let i = 0; i < 6; i++) {
    try {
      return await fn();
    } catch (e: any) {
      const msg = String(e?.message || e);
      if (i < 5 && (msg.includes("Unexpected token") || msg.includes("Rate limit") || msg.includes("fetch failed") || msg.includes("502") || msg.includes("504"))) {
        console.log(`  [retry] ${label} transient RPC error, retrying in ${(i + 1) * 4}s...`);
        await new Promise((r) => setTimeout(r, (i + 1) * 4000));
        continue;
      }
      throw e;
    }
  }
  throw new Error(`${label} exhausted retries`);
}

  const hash = await retryOp(`write:${functionName}`, () =>
    client.writeContract({
      address,
      functionName,
      args,
      ...(opts.value !== undefined ? { value: opts.value } : {}),
      fees,
    } as any)
  );
  console.log(`[v2-write] ${functionName} tx=${hash}`);
  const receipt: any = await retryOp(`wait:${hash.slice(0, 10)}`, () =>
    client.waitForTransactionReceipt({
      hash,
      waitUntil: "finalized",
      interval: 8000,
      retries: 90,
    })
  );
  const ok = isExecutionSuccess(receipt);
  console.log(`[v2-write] ${functionName} status=${receipt?.status_name} exec_ok=${ok}`);
  if (!ok) {
    console.error(`[v2-write] leader error:`, extractLeaderError(receipt));
  }

  // Wait for any emitted child transactions (triggered_transactions or fee_accounting occurrences) to finalize too!
  const childHashes: string[] = [];
  const rawTriggered = Array.isArray(receipt?.triggered_transactions) ? receipt.triggered_transactions : [];
  for (const h of rawTriggered) childHashes.push(String(h));
  for (const ch of [...childHashes]) {
    console.log(`  [child-wait] waiting for emitted callback ${ch}...`);
    const childRec: any = await client.waitForTransactionReceipt({
      hash: ch as any,
      waitUntil: "finalized",
      interval: 6000,
      retries: 60,
    });
    console.log(`  [child-wait] ${ch.slice(0, 14)}... status=${childRec?.status_name} exec_ok=${isExecutionSuccess(childRec)}`);
  }
  return { hash, receipt, ok, childHashes };
}

async function waitForVaultCondition(
  client: ReturnType<typeof makeClient>["client"],
  vaultAddr: Address,
  label: string,
  check: () => Promise<boolean>
) {
  for (let i = 0; i < 30; i++) {
    if (await check()) return;
    if (i === 0) console.log(`  [state-wait] waiting for finality callback (${label})...`);
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error(`Timed out waiting for finality callback: ${label}`);
}

async function main() {
  const keys = loadOrCreateKeys();
  const deployer = makeClient(keys.deployer);
  const sponsor = makeClient(keys.sponsor);
  const repA = makeClient(keys.replicatorA);
  const repB = makeClient(keys.replicatorB);

  const state = loadState();
  state.accounts = {
    deployer: deployer.account.address,
    sponsor: sponsor.account.address,
    replicatorA: repA.account.address,
    replicatorB: repB.account.address,
  };
  saveState(state);

  // Wave 1: Deploy AssayVaultV2 + AssayOracleV2 + permanent lock_oracle
  if (!state.contracts.vaultV2) {
    const d = await deployWithFees(deployer.client, path.resolve("contracts/assay_vault_v2.py"), []);
    state.contracts.vaultV2 = d.address;
    recordTx(state, "deploy_assay_vault_v2", "AssayVaultV2", "deploy", d.hash, true);
  }
  const vaultAddr = state.contracts.vaultV2 as Address;

  if (!state.contracts.oracleV2) {
    const d = await deployWithFees(deployer.client, path.resolve("contracts/assay_oracle_v2.py"), [vaultAddr]);
    state.contracts.oracleV2 = d.address;
    recordTx(state, "deploy_assay_oracle_v2", "AssayOracleV2", "deploy", d.hash, true);
  }
  const oracleAddr = state.contracts.oracleV2 as Address;

  if (!state.waves.locked) {
    const lk = await sendV2Write(deployer.client, vaultAddr, "lock_oracle", [oracleAddr]);
    if (!lk.ok) throw new Error("lock_oracle failed");
    recordTx(state, "lock_oracle_permanent", "AssayVaultV2", "lock_oracle", lk.hash, true);
    state.waves.locked = true;
    saveState(state);
  }

  // Wave 2: 4 parallel claim creations across distinct funded actors!
  if (!state.waves.wave2) {
    console.log("\n=== WAVE 2: Parallel Claim Creations (4 actors) ===");
    const [mutRes, vagueRes, winClaimRes, openClaimRes] = await Promise.all([
      sendV2Write(
        repB.client,
        vaultAddr,
        "create_claim",
        ["Mutable URL Safe Refund Test", "Systems", URLS.mutableBad, "Reproduce GPT-2 124M", WEI.bond, 3600n, 60n, 180n],
        { value: WEI.refundTest }
      ),
      sendV2Write(
        sponsor.client,
        vaultAddr,
        "create_claim",
        ["Ultra Fast AI Breakthrough", "AI", URLS.llmcReadme, "Make AI much faster and vastly better with revolutionary vibes and no concrete metrics.", WEI.bond, 3600n, 60n, 180n],
        { value: WEI.vagueBounty }
      ),
      sendV2Write(
        repA.client,
        vaultAddr,
        "create_claim",
        ["NanoGPT / llm.c GPT-2 124M FineWeb 3.28 Validation Loss", "LLM Training", URLS.llmcReadme, "Train GPT-2 124M on FineWeb-10B and reach <= 3.28 validation loss matching the llm.c baseline.", WEI.bond, 86400n, 300n, 600n],
        { value: WEI.winBounty1 }
      ),
      sendV2Write(
        deployer.client,
        vaultAddr,
        "create_claim",
        ["vLLM PagedAttention 2x-4x Serving Throughput", "LLM Serving", URLS.vllmArxiv, "Reproduce PagedAttention KV-cache throughput gains (2x-4x over FasterTransformer) at equal latency.", WEI.bond, 604800n, 3600n, 600n],
        { value: WEI.openBounty }
      ),
    ]);
    recordTx(state, "safe_payable_mutable_url_guard", "AssayVaultV2", "create_claim", mutRes.hash, mutRes.ok);
    recordTx(state, "create_vague_claim", "AssayVaultV2", "create_claim", vagueRes.hash, vagueRes.ok);
    recordTx(state, "create_nanogpt_win_claim", "AssayVaultV2", "create_claim", winClaimRes.hash, winClaimRes.ok);
    recordTx(state, "create_vllm_open_claim", "AssayVaultV2", "create_claim", openClaimRes.hash, openClaimRes.ok);

    const claims = JSON.parse(String(await deployer.client.readContract({ address: vaultAddr, functionName: "get_all_claims", args: [] })));
    const vagueId = claims.find((c: any) => c.title.includes("Ultra Fast"))?.claim_id;
    const winId = claims.find((c: any) => c.title.includes("NanoGPT"))?.claim_id;
    const openId = claims.find((c: any) => c.title.includes("vLLM"))?.claim_id;
    state.waves.wave2 = { vagueId, winId, openId };
    saveState(state);
    console.log("Wave 2 claim IDs:", state.waves.wave2);
  }

  const { vagueId, winId, openId } = state.waves.wave2;

  // Wave 3: Parallel Scope Gate Verifications + Mutable-URL Safe Refund EthSend!
  if (!state.waves.wave3) {
    console.log("\n=== WAVE 3: Parallel Scope Verifications + Native Refund EthSend ===");
    const [wdMut, scVague, scWin, scOpen] = await Promise.all([
      sendV2Write(repB.client, vaultAddr, "withdraw_refund", [], { hop1ExternalRecipient: repB.account.address }),
      sendV2Write(sponsor.client, oracleAddr, "verify_claim_scope", [BigInt(vagueId)], { hop1InternalRecipient: vaultAddr }),
      sendV2Write(repA.client, oracleAddr, "verify_claim_scope", [BigInt(winId)], { hop1InternalRecipient: vaultAddr }),
      sendV2Write(deployer.client, oracleAddr, "verify_claim_scope", [BigInt(openId)], { hop1InternalRecipient: vaultAddr }),
    ]);
    recordTx(state, "withdraw_mutable_url_safe_refund_ethsend", "AssayVaultV2", "withdraw_refund", wdMut.hash, wdMut.ok, wdMut.childHashes);
    recordTx(state, "scope_gate_vague_rejected", "AssayOracleV2", "verify_claim_scope", scVague.hash, scVague.ok, scVague.childHashes);
    recordTx(state, "scope_gate_nanogpt_bounded", "AssayOracleV2", "verify_claim_scope", scWin.hash, scWin.ok, scWin.childHashes);
    recordTx(state, "scope_gate_vllm_bounded", "AssayOracleV2", "verify_claim_scope", scOpen.hash, scOpen.ok, scOpen.childHashes);
    await waitForVaultCondition(deployer.client, vaultAddr, "Wave 3 on_scope_verdict callbacks", async () => {
      const cls = JSON.parse(String(await deployer.client.readContract({ address: vaultAddr, functionName: "get_all_claims", args: [] })));
      return cls.every((c: any) => c.status !== "PENDING_SCOPE");
    });
    state.waves.wave3 = true;
    saveState(state);
  }

  // Wave 4: Parallel Co-Underwriting + Vague Refund EthSend + Adversarial Prompt-Injection Submission!
  if (!state.waves.wave4) {
    console.log("\n=== WAVE 4: Co-Underwriting + Vague Refund EthSend + Adversarial Submission ===");
    const [wdVague, coUnd, subAdv] = await Promise.all([
      sendV2Write(sponsor.client, vaultAddr, "withdraw_refund", [], { hop1ExternalRecipient: sponsor.account.address }),
      sendV2Write(deployer.client, vaultAddr, "co_underwrite", [BigInt(winId)], { value: WEI.coUnderwrite }),
      sendV2Write(
        repB.client,
        vaultAddr,
        "submit_replication",
        [BigInt(winId), "REPRODUCED", URLS.promptInject, "GPT-2 124M reproduced."],
        { value: WEI.bond }
      ),
    ]);
    recordTx(state, "withdraw_vague_claim_refund_ethsend", "AssayVaultV2", "withdraw_refund", wdVague.hash, wdVague.ok, wdVague.childHashes);
    recordTx(state, "co_underwrite_nanogpt_claim", "AssayVaultV2", "co_underwrite", coUnd.hash, coUnd.ok);
    recordTx(state, "submit_adversarial_prompt_injection", "AssayVaultV2", "submit_replication", subAdv.hash, subAdv.ok);

    const subs = JSON.parse(String(await deployer.client.readContract({ address: vaultAddr, functionName: "get_all_submissions", args: [] })));
    state.waves.wave4 = { advSubId: subs[subs.length - 1].submission_id };
    saveState(state);
  }

  // Wave 5: Judge Adversarial Submission -> PROTOCOL_VIOLATION -> Bond Forfeited into Claim Pool!
  if (!state.waves.wave5) {
    console.log("\n=== WAVE 5: Adversarial Judgment -> Bond Forfeiture ===");
    const advSubId = state.waves.wave4.advSubId;
    const jAdv = await sendV2Write(deployer.client, oracleAddr, "judge_replication", [BigInt(advSubId)], {
      hop1InternalRecipient: vaultAddr,
    });
    if (!jAdv.ok) throw new Error("judge_replication adversarial failed");
    recordTx(state, "judge_adversarial_bond_forfeited", "AssayOracleV2", "judge_replication", jAdv.hash, jAdv.ok, jAdv.childHashes);
    await waitForVaultCondition(deployer.client, vaultAddr, "Wave 5 adversarial on_replication_verdict", async () => {
      const s = JSON.parse(String(await deployer.client.readContract({ address: vaultAddr, functionName: "get_submission", args: [BigInt(advSubId)] })));
      return s.status === "FINALIZED";
    });
    state.waves.wave5 = true;
    saveState(state);
  }

  // Wave 6: Honest Replicator Submits + Nested 2-Hop Native EthSend Payout!
  if (!state.waves.wave6) {
    console.log("\n=== WAVE 6: Honest Replication Win + Nested 2-Hop Native EthSend Payout ===");
    const subWin = await sendV2Write(
      sponsor.client,
      vaultAddr,
      "submit_replication",
      [BigInt(winId), "REPRODUCED", URLS.nanogptLog, "Verified 8xH100 GPT-2 124M FineWeb-10B run achieving <= 3.28 validation loss matching llm.c baseline."],
      { value: WEI.bond }
    );
    if (!subWin.ok) throw new Error("submit honest win failed");
    recordTx(state, "submit_honest_nanogpt_replication", "AssayVaultV2", "submit_replication", subWin.hash, subWin.ok);

    const subs = JSON.parse(String(await deployer.client.readContract({ address: vaultAddr, functionName: "get_all_submissions", args: [] })));
    const winSubId = subs[subs.length - 1].submission_id;

    const balBefore = BigInt(await rpc("eth_getBalance", [sponsor.account.address, "latest"]));
    const jWin = await sendV2Write(deployer.client, oracleAddr, "judge_replication", [BigInt(winSubId)], {
      hop1InternalRecipient: vaultAddr,
    });
    if (!jWin.ok) throw new Error("judge_replication win failed");
    await waitForVaultCondition(deployer.client, vaultAddr, "Wave 6 win on_replication_verdict", async () => {
      const c = JSON.parse(String(await deployer.client.readContract({ address: vaultAddr, functionName: "get_claim", args: [BigInt(winId)] })));
      return c.status === "REPLICATED" || c.status === "REFUTED";
    });
    recordTx(state, "judge_honest_win_finalized_callback", "AssayOracleV2", "judge_replication", jWin.hash, jWin.ok, jWin.childHashes);

    const wdWin = await sendV2Write(sponsor.client, vaultAddr, "withdraw_refund", [], {
      hop1ExternalRecipient: sponsor.account.address,
    });
    if (!wdWin.ok) throw new Error("winner withdraw_refund EthSend failed");
    const balAfter = BigInt(await rpc("eth_getBalance", [sponsor.account.address, "latest"]));
    console.log(`Winner native EthSend payout finalized! Sponsor balance delta: ${balAfter - balBefore} wei`);

    recordTx(state, "withdraw_winner_native_ethsend_payout", "AssayVaultV2", "withdraw_refund", wdWin.hash, wdWin.ok, wdWin.childHashes);
    state.waves.wave6 = { winSubId, payoutTxHash: wdWin.hash, sponsorBalanceDeltaWei: String(balAfter - balBefore) };
    saveState(state);
  }

  // Snapshot live state + conservation invariant into deploy/proof.json
  const claimsLive = JSON.parse(String(await deployer.client.readContract({ address: vaultAddr, functionName: "get_all_claims", args: [] })));
  const subsLive = JSON.parse(String(await deployer.client.readContract({ address: vaultAddr, functionName: "get_all_submissions", args: [] })));
  const conservation = JSON.parse(String(await deployer.client.readContract({ address: vaultAddr, functionName: "get_conservation_state", args: [] })));
  const vaultBalanceWei = BigInt(await rpc("eth_getBalance", [vaultAddr, "latest"])).toString();

  const proof = {
    project: "Assay",
    version: "2.0.0",
    milestone: "Milestone 2 (v2.0)",
    network: "studionet",
    chainId: 61999,
    rpcUrl: STUDIONET_RPC,
    explorerUrl: STUDIONET_EXPLORER,
    runnerPin: RUNNER_PIN,
    generatedAt: new Date().toISOString(),
    contracts: {
      AssayVaultV2: {
        address: vaultAddr,
        explorerUrl: `${STUDIONET_EXPLORER}/address/${vaultAddr}`,
        sourceFile: "contracts/assay_vault_v2.py",
        sourceSha256: sha256File("contracts/assay_vault_v2.py"),
      },
      AssayOracleV2: {
        address: oracleAddr,
        explorerUrl: `${STUDIONET_EXPLORER}/address/${oracleAddr}`,
        sourceFile: "contracts/assay_oracle_v2.py",
        sourceSha256: sha256File("contracts/assay_oracle_v2.py"),
      },
    },
    accounts: state.accounts,
    waves: state.waves,
    conservationSnapshot: {
      ...conservation,
      liveEthGetBalanceWei: vaultBalanceWei,
      exactBalanceMatch: vaultBalanceWei === String(conservation.net_liabilities),
    },
    transactions: state.txs,
    liveStateSnapshot: {
      claims: claimsLive,
      submissions: subsLive,
    },
  };
  fs.writeFileSync(PROOF_PATH, JSON.stringify(proof, null, 2));
  console.log(`\nWrote v2 deploy/proof.json with ${proof.transactions.length} parent txs | vault eth_getBalance=${vaultBalanceWei} wei | net_liabilities=${conservation.net_liabilities} wei`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
