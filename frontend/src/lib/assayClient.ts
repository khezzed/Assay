import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import type { Address } from "viem";
import type { BountyRecord, ClaimRecord, SubmissionRecord } from "../types";

export const STUDIONET_RPC = "https://studio.genlayer.com/api";
export const STUDIONET_EXPLORER = "https://explorer-studio.genlayer.com";

export const CONTRACTS = {
  claimRegistry: "0x3F952FcF04f5014C3A01F9C3fd1F9cd5EB1b62df" as Address,
  replicationEscrow: "0x8E5be55b1d09931C3591093Be147A2db4e987126" as Address,
  replicationJudge: "0x032e823F538c600B497983B66a21cE96fc2003Bb" as Address,
};

const readClient = createClient({
  chain: studionet,
  endpoint: STUDIONET_RPC,
});

export function validateImmutableUrlClient(url: string): { valid: boolean; reason?: string } {
  const u = (url || "").trim();
  if (!u.startsWith("https://")) {
    return { valid: false, reason: "URL must start with https://" };
  }
  if (/^https:\/\/raw\.githubusercontent\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/[0-9a-fA-F]{40}\/.+/.test(u)) {
    return { valid: true };
  }
  if (/^https:\/\/export\.arxiv\.org\/api\/query\?id_list=[0-9]{4}\.[0-9]{4,5}v[0-9]+$/.test(u)) {
    return { valid: true };
  }
  if (/^https:\/\/web\.archive\.org\/web\/[0-9]{14}id_\/https?:\/\/.+/.test(u)) {
    return { valid: true };
  }
  if (/^https:\/\/en\.wikipedia\.org\/w\/index\.php\?title=[^&\s]+&oldid=[0-9]+$/.test(u)) {
    return { valid: true };
  }
  return {
    valid: false,
    reason:
      "Must be an immutable pinned URL: commit-pinned raw.githubusercontent.com (40-char SHA, not main/master), versioned export.arxiv.org (?id_list=...vN), web.archive.org/.../<14-digit-ts>id_/..., or Wikipedia ?oldid=.",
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

export async function sendWalletWrite(
  account: Address,
  contractAddress: Address,
  functionName: string,
  args: any[],
  onStage?: (stage: "submitted" | "pending" | "accepted" | "finalized-success" | "finalized-error", hash?: string) => void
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
  if (feeEst?.distribution !== undefined) fees.distribution = feeEst.distribution;
  if (feeEst?.messageAllocations !== undefined) fees.messageAllocations = feeEst.messageAllocations;
  if (feeEst?.feeValue !== undefined) fees.feeValue = feeEst.feeValue;

  const hash = await walletClient.writeContract({
    address: contractAddress,
    functionName,
    args,
    fees,
  });
  onStage?.("submitted", hash);
  onStage?.("pending", hash);

  const receipt = await walletClient.waitForTransactionReceipt({
    hash,
    waitUntil: "finalized",
    interval: 8000,
    retries: 90,
  });

  const lr = (receipt as any)?.consensus_data?.leader_receipt?.[0];
  const ok =
    lr?.execution_result
      ? String(lr.execution_result).toUpperCase() === "SUCCESS"
      : !lr?.error && !(receipt as any)?.error;

  onStage?.(ok ? "finalized-success" : "finalized-error", hash);
  return { hash, receipt, ok };
}
