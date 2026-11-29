import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import type { Address } from "viem";
import type { BountyRecord, ClaimRecord, SubmissionRecord, TxLifecycle, TxTracker } from "../types";

export const STUDIONET_RPC = "https://studio.genlayer.com/api";
export const STUDIONET_EXPLORER = "https://explorer-studio.genlayer.com";
const PENDING_TX_KEY = "assay_pending_tx_v1";

// Live StudioNet hardened v0.4.0 contracts
export const CONTRACTS = {
  claimRegistry: "0x1401e492E0ADA1383ca64BA95ae659be18c9De99" as Address,
  replicationEscrow: "0x9B0a2Dd763F67578EC829BeE958B0bE934747723" as Address,
  replicationJudge: "0x16d367137A4216c3E2e3e69cD36049cEa55A5480" as Address,
};

const readClient = createClient({
  chain: studionet,
  endpoint: STUDIONET_RPC,
});

export function savePendingTx(tx: TxTracker | null) {
  try {
    if (!tx) localStorage.removeItem(PENDING_TX_KEY);
    else localStorage.setItem(PENDING_TX_KEY, JSON.stringify({ ...tx, updatedAt: Date.now() }));
  } catch {
    // ignore storage errors
  }
}

export function loadPendingTx(): TxTracker | null {
  try {
    const raw = localStorage.getItem(PENDING_TX_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TxTracker;
    if (!parsed.hash || !parsed.label) return null;
    // Expire stale local entries after 30 minutes
    if (parsed.updatedAt && Date.now() - parsed.updatedAt > 30 * 60 * 1000) {
      localStorage.removeItem(PENDING_TX_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function validateImmutableUrlClient(url: string): { valid: boolean; reason?: string } {
  const u = (url || "").trim();
  if (!u.startsWith("https://")) {
    return { valid: false, reason: "URL must start with https://" };
  }
  if (u.includes("..") || /\s/.test(u)) {
    return { valid: false, reason: "URL must not contain path traversal (..) or whitespace." };
  }
  if (/^https:\/\/raw\.githubusercontent\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/[0-9a-fA-F]{40}\/[A-Za-z0-9_./-]+$/.test(u)) {
    return { valid: true };
  }
  if (/^https:\/\/export\.arxiv\.org\/api\/query\?id_list=[0-9]{4}\.[0-9]{4,5}v[0-9]+$/.test(u)) {
    return { valid: true };
  }
  if (/^https:\/\/web\.archive\.org\/web\/[0-9]{14}id_\/https?:\/\/[^\s#]+$/.test(u)) {
    return { valid: true };
  }
  if (/^https:\/\/en\.wikipedia\.org\/w\/index\.php\?title=[^&\s#]+&oldid=[0-9]+$/.test(u)) {
    return { valid: true };
  }
  return {
    valid: false,
    reason:
      "Must be an immutable pinned URL: commit-pinned raw.githubusercontent.com (40-char SHA, no query/fragment), versioned export.arxiv.org (?id_list=...vN), web.archive.org/.../<14-digit-ts>id_/..., or Wikipedia ?oldid=.",
  };
}

export function formatSourceBadge(url: string): { host: string; ref: string } {
  if (url.includes("export.arxiv.org")) {
    const m = url.match(/id_list=([^&]+)/);
    return { host: "arXiv", ref: m ? m[1] : "versioned" };
  }
  if (url.includes("raw.githubusercontent.com")) {
    const parts = url.replace("https://raw.githubusercontent.com/", "").split("/");
    return { host: `${parts[0]}/${parts[1]}`, ref: `@${(parts[2] || "").slice(0, 7)}` };
  }
  if (url.includes("web.archive.org")) {
    return { host: "Wayback Archive", ref: "id_ snapshot" };
  }
  if (url.includes("wikipedia.org")) {
    return { host: "Wikipedia", ref: "oldid" };
  }
  return { host: "Pinned Source", ref: "immutable" };
}

export async function fetchAllLiveState(): Promise<{
  claims: ClaimRecord[];
  bounties: BountyRecord[];
  submissions: SubmissionRecord[];
}> {
  const [claimsRaw, bountiesRaw, subsRaw] = await Promise.all([
    readClient.readContract({ address: CONTRACTS.claimRegistry, functionName: "get_all_claims", args: [] }),
    readClient.readContract({ address: CONTRACTS.replicationEscrow, functionName: "get_all_bounties", args: [] }),
    readClient.readContract({ address: CONTRACTS.replicationJudge, functionName: "get_all_submissions", args: [] }),
  ]);

  const claims: ClaimRecord[] = claimsRaw ? JSON.parse(String(claimsRaw)) : [];
  const bounties: BountyRecord[] = bountiesRaw ? JSON.parse(String(bountiesRaw)) : [];
  const submissions: SubmissionRecord[] = subsRaw ? JSON.parse(String(subsRaw)) : [];
  return { claims, bounties, submissions };
}

export async function fetchClaimCount(): Promise<number> {
  const n = await readClient.readContract({
    address: CONTRACTS.claimRegistry,
    functionName: "get_claim_count",
    args: [],
  });
  return Number(n ?? 0);
}

export async function fetchClaimById(claimId: number): Promise<ClaimRecord | null> {
  const raw = await readClient.readContract({
    address: CONTRACTS.claimRegistry,
    functionName: "get_claim",
    args: [claimId],
  });
  return raw ? (JSON.parse(String(raw)) as ClaimRecord) : null;
}

export async function fetchUserEscrowState(address: string): Promise<{ balance: number; withdrawn: number }> {
  const [bal, wd] = await Promise.all([
    readClient.readContract({ address: CONTRACTS.replicationEscrow, functionName: "get_balance", args: [address] }),
    readClient.readContract({ address: CONTRACTS.replicationEscrow, functionName: "get_withdrawn", args: [address] }),
  ]);
  return { balance: Number(bal ?? 0), withdrawn: Number(wd ?? 0) };
}

export async function fetchHasBond(claimId: number, address: string): Promise<boolean> {
  const res = await readClient.readContract({
    address: CONTRACTS.replicationEscrow,
    functionName: "has_active_bond",
    args: [claimId, address],
  });
  return Boolean(res);
}

export async function connectBrowserWallet(): Promise<Address> {
  const eth = (window as any).ethereum;
  if (!eth) {
    throw new Error("No EVM wallet detected. Install MetaMask or Rabby to submit claims or replications.");
  }
  const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
  if (!accounts || !accounts.length) {
    throw new Error("No account authorized.");
  }
  return accounts[0] as Address;
}

async function rpcGetTx(hash: string): Promise<any> {
  const res = await fetch(STUDIONET_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getTransactionByHash", params: [hash] }),
  });
  const data = await res.json();
  return data?.result;
}

export async function pollTxToFinality(
  hash: string,
  label: string,
  onStage?: (stage: TxLifecycle, hash?: string) => void
): Promise<{ receipt: any; ok: boolean }> {
  const maxAttempts = 100;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const rec = await rpcGetTx(hash);
      const status = String(rec?.status_name ?? rec?.status ?? "").toUpperCase();
      if (status === "ACCEPTED" || status === "UNDETERMINED") {
        savePendingTx({ label, hash, stage: "accepted" });
        onStage?.("accepted", hash);
      } else if (status === "FINALIZED") {
        const lr = rec?.consensus_data?.leader_receipt?.[0];
        const ok = lr?.execution_result
          ? String(lr.execution_result).toUpperCase() === "SUCCESS"
          : !lr?.error && !rec?.error;
        const finalStage: TxLifecycle = ok ? "finalized-success" : "finalized-error";
        savePendingTx(null);
        onStage?.(finalStage, hash);
        return { receipt: rec, ok };
      } else {
        savePendingTx({ label, hash, stage: "pending" });
        onStage?.("pending", hash);
      }
    } catch {
      // transient network error; retry on next poll
    }
    await new Promise((r) => setTimeout(r, 6000));
  }
  throw new Error("Timed out waiting for StudioNet finality. Reload to resume polling.");
}

export async function sendWalletWrite(
  account: Address,
  contractAddress: Address,
  functionName: string,
  args: any[],
  label: string,
  onStage?: (stage: TxLifecycle, hash?: string) => void
): Promise<{ hash: string; receipt: any; ok: boolean }> {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error("No browser wallet connected.");

  const walletClient = createClient({
    chain: studionet,
    endpoint: STUDIONET_RPC,
    account,
    provider: eth,
  });

  let feeEst: any;
  try {
    feeEst = await walletClient.estimateTransactionFeesForWrite({
      address: contractAddress,
      functionName,
      args,
    } as any);
  } catch {
    feeEst = await walletClient.estimateTransactionFees();
  }

  const fees: Record<string, any> = {};
  if (feeEst?.distribution !== undefined) fees.distribution = { ...feeEst.distribution };
  if (feeEst?.messageAllocations !== undefined) {
    fees.messageAllocations = feeEst.messageAllocations.map((a: any) => ({ ...a }));
  }
  if (feeEst?.feeValue !== undefined) fees.feeValue = feeEst.feeValue;

  // Guarantee outgoing finality-callback allocations match conditional emit() targets
  const requiredRecipients: Address[] =
    functionName === "judge_metric_integrity"
      ? [CONTRACTS.replicationEscrow, CONTRACTS.claimRegistry]
      : functionName === "judge_protocol_parity" || functionName === "resolve_stalled_submission"
        ? [CONTRACTS.replicationEscrow]
        : functionName === "refund_expired_bounty"
          ? [CONTRACTS.claimRegistry]
          : [];

  if (requiredRecipients.length > 0) {
    const allocs: any[] = Array.isArray(fees.messageAllocations) ? fees.messageAllocations : [];
    const tpl = allocs[0];
    const defaultBudget = tpl?.budget !== undefined ? BigInt(tpl.budget) : 120000000000010352n;
    let added = 0n;
    for (const target of requiredRecipients) {
      if (!allocs.some((a) => String(a.recipient || "").toLowerCase() === target.toLowerCase())) {
        allocs.push({
          messageType: tpl?.messageType ?? 0,
          onAcceptance: false,
          recipient: target,
          budget: defaultBudget,
          feeParams: tpl?.feeParams ?? "0x",
        });
        added += defaultBudget;
      }
    }
    if (added > 0n) {
      fees.messageAllocations = allocs;
      if (fees.distribution) {
        fees.distribution.totalMessageFees = BigInt(fees.distribution.totalMessageFees ?? 0) + added;
      }
      if (fees.feeValue !== undefined) {
        fees.feeValue = BigInt(fees.feeValue) + added;
      }
    }
  }

  const hash = await walletClient.writeContract({
    address: contractAddress,
    functionName,
    args,
    fees,
  });

  savePendingTx({ label, hash, stage: "submitted" });
  onStage?.("submitted", hash);

  const { receipt, ok } = await pollTxToFinality(hash, label, onStage);
  return { hash, receipt, ok };
}
