import crypto from "node:crypto";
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
    if (data && !data.error) return data.result;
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

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf-8").digest("hex");
}

async function main() {
  const proofPath = path.resolve(process.cwd(), "deploy/proof.json");
  if (!fs.existsSync(proofPath)) {
    throw new Error("deploy/proof.json not found. Run deploy:v2 first.");
  }
  const proof = JSON.parse(fs.readFileSync(proofPath, "utf-8"));
  const client = createClient({ chain: studionet, endpoint: STUDIONET_RPC });

  console.log(`Verifying Assay v2.0 live proof manifest (${proof.transactions.length} parent txs)...\n`);

  // (a) Verify byte-for-byte code parity: live on-chain == local repo == manifest SHA-256
  let codeMismatches = 0;
  for (const [name, info] of Object.entries<any>(proof.contracts)) {
    const remoteRaw = await rpc("gen_getContractCode", [info.address]);
    const remote = decodeRemoteCode(String(remoteRaw || "")).replace(/\r\n/g, "\n");
    const local = fs.readFileSync(path.resolve(process.cwd(), info.sourceFile), "utf-8").replace(/\r\n/g, "\n");
    const remoteHash = sha256(remote);
    const localHash = sha256(local);
    const manifestHash = String(info.sourceSha256 || "");
    const match = remote === local && localHash === manifestHash;
    if (!match) codeMismatches++;
    console.log(`  [${match ? "OK" : "FAIL"}] Code parity ${name} (${info.address}): onchain==local==sha256(${localHash.slice(0, 12)}...) -> ${match}`);
  }

  // (b) Verify live conservation invariant: total_inbound - total_outbound == net_liabilities == live eth_getBalance
  const vaultAddr = proof.contracts.AssayVaultV2.address as Address;
  const cons = JSON.parse(String(await client.readContract({ address: vaultAddr, functionName: "get_conservation_state", args: [] })));
  const liveBalHex = await rpc("eth_getBalance", [vaultAddr, "latest"]);
  const liveBal = BigInt(liveBalHex || "0x0");
  const inbound = BigInt(cons.total_inbound);
  const outbound = BigInt(cons.total_outbound);
  const liabilities = BigInt(cons.net_liabilities);
  const conservationOk = cons.invariant_holds === true && inbound - outbound === liabilities && liabilities === liveBal;
  console.log(
    `\n  [${conservationOk ? "OK" : "FAIL"}] Conservation Invariant: inbound(${inbound}) - outbound(${outbound}) == liabilities(${liabilities}) == eth_getBalance(${liveBal}) | oracle_locked=${cons.oracle_locked}`
  );

  // Live claims & submissions summary
  const claims = JSON.parse(String(await client.readContract({ address: vaultAddr, functionName: "get_all_claims", args: [] })));
  const subs = JSON.parse(String(await client.readContract({ address: vaultAddr, functionName: "get_all_submissions", args: [] })));
  console.log(`\nLive AssayVaultV2 state: ${claims.length} claims, ${subs.length} submissions`);
  for (const c of claims) {
    console.log(`  Claim #${c.claim_id} [${c.status}] (${c.scope_verdict}) pool=${c.bounty_pool} wei — ${c.title}`);
  }
  for (const s of subs) {
    console.log(`  Sub #${s.submission_id} (Claim #${s.claim_id}) [${s.status}] verdict=${s.verdict} digest=${String(s.combined_digest).slice(0, 12)}...`);
  }

  // (c) Verify EVERY parent + emitted callback tx is FINALIZED with 0 errors
  console.log("\nVerifying all parent + callback transactions:");
  let verified = 0;
  let failed = 0;
  for (const tx of proof.transactions) {
    const allHashes = [tx.txHash, ...(Array.isArray(tx.childTxHashes) ? tx.childTxHashes : [])];
    for (let idx = 0; idx < allHashes.length; idx++) {
      const h = allHashes[idx];
      const rec = await rpc("eth_getTransactionByHash", [h]);
      const status = String(rec?.status_name ?? rec?.status ?? "UNKNOWN").toUpperCase();
      const execOk = isExecutionSuccess(rec);
      const pass = status === "FINALIZED" && execOk === true;
      if (pass) verified++;
      else failed++;
      const tag = idx === 0 ? tx.label : `  ↳ callback(${tx.label})`;
      console.log(`  [${pass ? "OK" : "FAIL"}] ${tag} -> ${h.slice(0, 14)}... status=${status} exec_ok=${execOk}`);
    }
  }

  const hasReplicated = claims.some((c: any) => c.status === "REPLICATED");
  const hasRejected = claims.some((c: any) => c.status === "REJECTED");
  const hasOpen = claims.some((c: any) => c.status === "OPEN");
  const hasForfeited = subs.some((s: any) => s.verdict === "PROTOCOL_VIOLATION" || s.verdict === "CHERRY_PICKED");
  const outcomesOk = hasReplicated && hasRejected && hasOpen && hasForfeited;
  console.log(`\nOutcome coverage: REPLICATED=${hasReplicated} REJECTED=${hasRejected} OPEN=${hasOpen} ADVERSARIAL_FORFEITED=${hasForfeited}`);
  console.log(`Verification complete: codeMismatches=${codeMismatches}, conservationOk=${conservationOk}, txs=${verified}/${verified + failed} passed (${failed} failed).`);

  if (codeMismatches > 0 || !conservationOk || failed > 0 || !outcomesOk) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
