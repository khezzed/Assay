import { createClient, encodeExternalMessageFeeParams, encodeInternalMessageFeeParams, MessageType } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import type { Address } from "viem";
import type { ClaimV2, ConservationState, EnrichedClaimV2, SubmissionV2, TxLifecycle } from "../types";

export const STUDIONET_RPC = "https://studio.genlayer.com/api";
export const STUDIONET_EXPLORER = "https://explorer-studio.genlayer.com";

export const CONTRACTS_V2 = {
  vault: (import.meta.env.VITE_VAULT_V2_ADDRESS || "0xff917f8641FC36CA06A1b706A19456951A8FD934") as Address,
  oracle: (import.meta.env.VITE_ORACLE_V2_ADDRESS || "0xe7450223073FBaC019a7E735A09CC6D6d063e0E3") as Address,
};

const readClient = createClient({ chain: studionet, endpoint: STUDIONET_RPC });

export function validateImmutableUrl(url: string): string | null {
  const u = (url || "").trim();
  if (!u.startsWith("https://") || u.includes("..") || /\s/.test(u)) return null;
  if (/^https:\/\/raw\.githubusercontent\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/[0-9a-fA-F]{40}\/[A-Za-z0-9_./-]+$/.test(u)) return u;
  if (/^https:\/\/export\.arxiv\.org\/api\/query\?id_list=[0-9]{4}\.[0-9]{4,5}v[0-9]+$/.test(u)) return u;
  if (/^https:\/\/web\.archive\.org\/web\/[0-9]{14}id_\/https?:\/\/[^\s#]+$/.test(u)) return u;
  if (/^https:\/\/en\.wikipedia\.org\/w\/index\.php\?title=[^&\s#]+&oldid=[0-9]+$/.test(u)) return u;
  if (/^https:\/\/registry\.npmjs\.org\/[A-Za-z0-9@._/-]+\/[0-9]+\.[0-9]+\.[0-9]+[A-Za-z0-9._-]*$/.test(u)) return u;
  return null;
}

export function formatGen(weiStr: string | number | bigint): string {
  const wei = BigInt(weiStr || 0);
  const whole = wei / 1_000_000_000_000_000_000n;
  const frac = (wei % 1_000_000_000_000_000_000n).toString().padStart(18, "0").slice(0, 5).replace(/0+$/, "");
  return frac ? `${whole}.${frac} GEN` : `${whole} GEN`;
}

export function shortAddr(addr: string): string {
  if (!addr || addr.length < 10) return addr || "—";
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function explorerTx(hash: string): string {
  return `${STUDIONET_EXPLORER}/transactions/${hash}`;
}

export function explorerAddr(addr: string): string {
  return `${STUDIONET_EXPLORER}/address/${addr}`;
}

async function rpcCall(method: string, params: any[]) {
  const res = await fetch(STUDIONET_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const data = await res.json();
  return data?.result;
}

export async function fetchLiveV2State(
  vaultAddr: Address = CONTRACTS_V2.vault
): Promise<{ claims: EnrichedClaimV2[]; conservation: ConservationState }> {
  const [claimsRaw, subsRaw, consRaw, balHex] = await Promise.all([
    readClient.readContract({ address: vaultAddr, functionName: "get_all_claims", args: [] }),
    readClient.readContract({ address: vaultAddr, functionName: "get_all_submissions", args: [] }),
    readClient.readContract({ address: vaultAddr, functionName: "get_conservation_state", args: [] }),
    rpcCall("eth_getBalance", [vaultAddr, "latest"]),
  ]);

  const claims: ClaimV2[] = claimsRaw ? JSON.parse(String(claimsRaw)) : [];
  const subs: SubmissionV2[] = subsRaw ? JSON.parse(String(subsRaw)) : [];
  const conservation: ConservationState = consRaw ? JSON.parse(String(consRaw)) : {
    total_inbound: "0",
    total_outbound: "0",
    net_liabilities: "0",
    invariant_holds: true,
    oracle_address: "",
    oracle_locked: false,
    last_safe_reject_reason: "",
  };
  conservation.liveEthGetBalanceWei = BigInt(balHex || "0x0").toString();

  const enriched: EnrichedClaimV2[] = claims
    .map((claim) => ({
      claim,
      submissions: subs
        .filter((s) => Number(s.claim_id) === Number(claim.claim_id))
        .sort((a, b) => Number(b.submission_id) - Number(a.submission_id)),
    }))
    .sort((a, b) => Number(b.claim.claim_id) - Number(a.claim.claim_id));

  return { claims: enriched, conservation };
}

export async function fetchRefundableBalance(addr: string, vaultAddr: Address = CONTRACTS_V2.vault): Promise<string> {
  const raw = await readClient.readContract({
    address: vaultAddr,
    functionName: "get_refundable_balance",
    args: [addr],
  });
  return String(raw ?? "0");
}

export async function connectBrowserWallet(): Promise<Address> {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error("No EVM browser wallet found. Install MetaMask or Rabby.");
  const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
  if (!accounts?.length) throw new Error("No wallet account authorized.");
  return accounts[0] as Address;
}

export function subscribeAccountsChanged(onChange: (addr: Address | null) => void): () => void {
  const eth = (window as any).ethereum;
  if (!eth?.on) return () => {};
  const handler = (accounts: string[]) => {
    onChange(accounts && accounts.length > 0 ? (accounts[0] as Address) : null);
  };
  eth.on("accountsChanged", handler);
  return () => eth.removeListener?.("accountsChanged", handler);
}

export async function pollTxToFinality(
  hash: string,
  onStage?: (stage: TxLifecycle, hash?: string) => void
): Promise<{ receipt: any; ok: boolean }> {
  for (let i = 0; i < 90; i++) {
    try {
      const rec = await rpcCall("eth_getTransactionByHash", [hash]);
      const status = String(rec?.status_name ?? rec?.status ?? "").toUpperCase();
      if (status === "ACCEPTED" || status === "UNDETERMINED") {
        onStage?.("accepted", hash);
      } else if (status === "FINALIZED") {
        const lr = rec?.consensus_data?.leader_receipt?.[0];
        const ok = lr?.execution_result ? String(lr.execution_result).toUpperCase() === "SUCCESS" : !lr?.error && !rec?.error;
        onStage?.(ok ? "finalized-success" : "finalized-error", hash);
        return { receipt: rec, ok };
      } else {
        onStage?.("pending", hash);
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 6000));
  }
  throw new Error("Timed out waiting for StudioNet finality.");
}

export async function sendV2WalletWrite(
  account: Address,
  contractAddress: Address,
  functionName: string,
  args: any[],
  opts: {
    value?: bigint;
    hop1Recipient?: Address;
    hop2EoaRecipient?: Address;
    onStage?: (stage: TxLifecycle, hash?: string) => void;
  } = {}
): Promise<{ hash: string; receipt: any; ok: boolean }> {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error("Connect a browser wallet first.");
  const walletClient = createClient({ chain: studionet, endpoint: STUDIONET_RPC, account, provider: eth });

  let feeEst: any;
  try {
    feeEst = await walletClient.estimateTransactionFeesForWrite({
      address: contractAddress,
      functionName,
      args,
      ...(opts.value !== undefined ? { value: opts.value } : {}),
    } as any);
  } catch {
    feeEst = await walletClient.estimateTransactionFees();
  }

  const fees: Record<string, any> = {};
  if (feeEst?.distribution !== undefined) fees.distribution = { ...feeEst.distribution };
  if (feeEst?.messageAllocations !== undefined) fees.messageAllocations = feeEst.messageAllocations.map((a: any) => ({ ...a }));
  if (feeEst?.feeValue !== undefined) fees.feeValue = feeEst.feeValue;

  if (opts.hop1Recipient) {
    const extFeeParams = encodeExternalMessageFeeParams({ gasLimit: 100000n, maxGasPrice: 100_000_000_000n });
    const extBudget = 100000n * 100_000_000_000n;
    const isWithdraw = functionName === "withdraw_refund";
    const prevTotalMsg = BigInt(fees.distribution?.totalMessageFees ?? 0);
    if (isWithdraw) {
      fees.messageAllocations = [
        { messageType: MessageType.External, onAcceptance: false, recipient: opts.hop1Recipient, budget: extBudget, feeParams: extFeeParams },
      ];
      if (fees.distribution) fees.distribution.totalMessageFees = extBudget;
      if (fees.feeValue !== undefined) fees.feeValue = BigInt(fees.feeValue) - prevTotalMsg + extBudget;
    } else {
      const existing: any[] = Array.isArray(fees.messageAllocations) ? fees.messageAllocations : [];
      const tpl = existing.find((a) => Number(a.messageType) === MessageType.Internal) ?? existing[0];
      const hop1Own = tpl?.budget !== undefined ? BigInt(tpl.budget) : 140_000_000_000_010_352n;
      const hop1FeeParams = tpl?.feeParams && tpl.feeParams !== "0x" ? tpl.feeParams : encodeInternalMessageFeeParams({});
      const hop2Budget = opts.hop2EoaRecipient ? extBudget : 0n;
      const hop1Budget = hop1Own + hop2Budget;
      const allocs: any[] = [
        { messageType: MessageType.Internal, onAcceptance: false, recipient: opts.hop1Recipient, budget: hop1Budget, feeParams: hop1FeeParams },
      ];
      if (opts.hop2EoaRecipient) {
        allocs.push({ messageType: MessageType.External, onAcceptance: false, recipient: opts.hop2EoaRecipient, budget: hop2Budget, parentIndex: 0n, feeParams: extFeeParams });
      }
      fees.messageAllocations = allocs;
      if (fees.distribution) fees.distribution.totalMessageFees = hop1Budget;
      if (fees.feeValue !== undefined) fees.feeValue = BigInt(fees.feeValue) - prevTotalMsg + hop1Budget;
    }
  }

  const hash = await walletClient.writeContract({
    address: contractAddress,
    functionName,
    args,
    ...(opts.value !== undefined ? { value: opts.value } : {}),
    fees,
  } as any);

  opts.onStage?.("submitted", hash);
  const { receipt, ok } = await pollTxToFinality(hash, opts.onStage);
  return { hash, receipt, ok };
}
