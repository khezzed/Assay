import fs from "node:fs";
import path from "node:path";
import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import type { Address } from "viem";
import { isExecutionSuccess, STUDIONET_RPC } from "./studionet.js";

async function rpc(method: string, params: any[]) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(STUDIONET_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      // Transient HTML gateway response — retry
    }
    if (data && !data.error) {
      return data.result;
    }
    const retryAfter = Number(data?.error?.data?.retry_after_seconds ?? 0);
    const delayMs = retryAfter > 0 ? (retryAfter + 1) * 1000 : Math.min(2000 * (attempt + 1), 10000);
    if (attempt < 5) {
      await new Promise((r) => setTimeout(r, delayMs));
      continue;
    }
    throw new Error(`RPC ${method} failed: ${data?.error?.message ?? text.slice(0, 120)}`);
  }
}

function decodeRemoteCode(raw: string): string {
  try {
    const b = Buffer.from(raw, "base64").toString("utf-8");
    if (b.startsWith("# v0.4.0")) return b;
  } catch {
    // already utf-8
  }
  return raw;
}

async function main() {
  const proofPath = path.resolve(process.cwd(), "deploy/proof.json");
  if (!fs.existsSync(proofPath)) {
    throw new Error("deploy/proof.json not found. Run npm run deploy:studionet first.");
  }
  const proof = JSON.parse(fs.readFileSync(proofPath, "utf-8"));
  const client = createClient({ chain: studionet, endpoint: STUDIONET_RPC });

  console.log(`Verifying Assay live proof manifest (${proof.transactions.length} transactions)...\n`);

  // 1. Verify 100% byte-for-byte on-chain source code parity via gen_getContractCode
  let codeMismatches = 0;
  for (const [name, info] of Object.entries<any>(proof.contracts)) {
    const remoteRaw = await rpc("gen_getContractCode", [info.address]);
    const remote = decodeRemoteCode(String(remoteRaw || "")).replace(/\r\n/g, "\n");
    const local = fs.readFileSync(path.resolve(process.cwd(), info.sourceFile), "utf-8").replace(/\r\n/g, "\n");
    const match = remote === local;
    if (!match) codeMismatches++;
    console.log(`  [${match ? "OK" : "FAIL"}] Code parity ${name} (${info.address}): exact_match=${match}`);
  }

  // 2. Verify live contract state
  const regAddr = proof.contracts.ClaimRegistry.address as Address;
  const escAddr = proof.contracts.ReplicationEscrow.address as Address;
  const jdgAddr = proof.contracts.ReplicationJudge.address as Address;

  const claims = JSON.parse(String(await client.readContract({ address: regAddr, functionName: "get_all_claims", args: [] })));
  const bounties = JSON.parse(String(await client.readContract({ address: escAddr, functionName: "get_all_bounties", args: [] })));
  const subs = JSON.parse(String(await client.readContract({ address: jdgAddr, functionName: "get_all_submissions", args: [] })));

  console.log(`\nLive StudioNet state: ${claims.length} claims, ${bounties.length} bounties, ${subs.length} submissions`);
  for (const c of claims) {
    console.log(`  Claim #${c.claim_id} [${c.status}] (${c.scope_verdict}) — ${c.title}`);
  }
  for (const s of subs) {
    console.log(`  Sub #${s.submission_id} (Claim #${s.claim_id}) stage=${s.stage} parity=${s.parity_verdict} metric=${s.metric_verdict} outcome=${s.final_outcome}`);
  }

  // 3. Strictly verify EVERY transaction is FINALIZED and matches expected executionSuccess vs expectedRevert
  console.log("\nVerifying transaction finality & execution outcomes:");
  let verified = 0;
  let failed = 0;
  for (const tx of proof.transactions) {
    const rec = await rpc("eth_getTransactionByHash", [tx.txHash]);
    const status = String(rec?.status_name ?? rec?.status ?? "UNKNOWN").toUpperCase();
    const isFinalized = status === "FINALIZED";
    const execOk = isExecutionSuccess(rec);
    const expectedOk = tx.expectedRevert ? false : true;
    const pass = isFinalized && execOk === expectedOk;
    if (pass) verified++;
    else failed++;
    console.log(
      `  [${pass ? "OK" : "FAIL"}] ${tx.label} -> ${tx.txHash.slice(0, 14)}... status=${status} exec_ok=${execOk} expected_ok=${expectedOk}`
    );
  }

  // 4. Verify all headline outcomes exist live on-chain
  const hasReplicated = claims.some((c: any) => c.status === "REPLICATED");
  const hasRefuted = claims.some((c: any) => c.status === "REFUTED");
  const hasRejected = claims.some((c: any) => c.status === "REJECTED");
  const hasExpired = claims.some((c: any) => c.status === "EXPIRED");
  const hasOpen = claims.some((c: any) => c.status === "OPEN");
  const hasStage2 = subs.some((s: any) => s.metric_verdict !== "");
  const outcomesOk = hasReplicated && hasRefuted && hasRejected && hasExpired && hasOpen && hasStage2;
  console.log(
    `\nOutcome coverage: REPLICATED=${hasReplicated} REFUTED=${hasRefuted} REJECTED=${hasRejected} EXPIRED=${hasExpired} OPEN=${hasOpen} STAGE2=${hasStage2}`
  );

  console.log(
    `\nVerification complete: codeMismatches=${codeMismatches}, txs=${verified}/${proof.transactions.length} passed (${failed} failed).`
  );
  if (codeMismatches > 0 || failed > 0 || !outcomesOk) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
