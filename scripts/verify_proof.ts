import fs from "node:fs";
import path from "node:path";
import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import type { Address } from "viem";
import { STUDIONET_RPC } from "./studionet.js";

async function rpc(method: string, params: any[]) {
  const res = await fetch(STUDIONET_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const data = (await res.json()) as any;
  return data.result;
}

async function main() {
  const proofPath = path.resolve(process.cwd(), "deploy/proof.json");
  if (!fs.existsSync(proofPath)) {
    throw new Error("deploy/proof.json not found. Run npm run deploy:studionet first.");
  }
  const proof = JSON.parse(fs.readFileSync(proofPath, "utf-8"));
  const client = createClient({ chain: studionet, endpoint: STUDIONET_RPC });

  console.log(`Verifying Assay live proof manifest (${proof.transactions.length} transactions)...`);

  const regAddr = proof.contracts.ClaimRegistry.address as Address;
  const escAddr = proof.contracts.ReplicationEscrow.address as Address;
  const jdgAddr = proof.contracts.ReplicationJudge.address as Address;

  const claims = JSON.parse(String(await client.readContract({ address: regAddr, functionName: "get_all_claims", args: [] })));
  const bounties = JSON.parse(String(await client.readContract({ address: escAddr, functionName: "get_all_bounties", args: [] })));
  const subs = JSON.parse(String(await client.readContract({ address: jdgAddr, functionName: "get_all_submissions", args: [] })));

  console.log(`Live StudioNet state: ${claims.length} claims, ${bounties.length} bounties, ${subs.length} submissions`);
  for (const c of claims) {
    console.log(`  Claim #${c.claim_id} [${c.status}] (${c.scope_verdict}) — ${c.title}`);
  }
  for (const s of subs) {
    console.log(`  Sub #${s.submission_id} (Claim #${s.claim_id}) stage=${s.stage} parity=${s.parity_verdict} metric=${s.metric_verdict} outcome=${s.final_outcome}`);
  }

  let verified = 0;
  let failed = 0;
  for (const tx of proof.transactions) {
    const rec = await rpc("eth_getTransactionByHash", [tx.txHash]);
    const status = String(rec?.status_name ?? rec?.status ?? "UNKNOWN");
    const ok = status.toUpperCase() === "FINALIZED" || status.toUpperCase() === "ACCEPTED";
    if (ok) verified++;
    else failed++;
    console.log(`  [${ok ? "OK" : "FAIL"}] ${tx.label} -> ${tx.txHash.slice(0, 14)}... (${status})`);
  }

  console.log(`\nVerification complete: ${verified}/${proof.transactions.length} transactions confirmed on StudioNet (${failed} failed).`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
