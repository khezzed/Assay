import React, { useState } from "react";
import { ExternalLink, Send, ShieldAlert, Wallet } from "lucide-react";
import type { Address } from "viem";
import type { EnrichedClaimV2, TxLifecycle } from "../types";
import { CONTRACTS_V2, explorerTx, formatGen, sendV2WalletWrite, validateImmutableUrl } from "../lib/assayV2Client";

interface Props {
  wallet: Address | null;
  refundableWei: string;
  claims: EnrichedClaimV2[];
  onConnect: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

export const WalletStudio: React.FC<Props> = ({ wallet, refundableWei, claims, onConnect, onRefresh }) => {
  const [title, setTitle] = useState("");
  const [domain, setDomain] = useState("LLM Training");
  const [baselineUrl, setBaselineUrl] = useState("");
  const [spec, setSpec] = useState("");
  const [bountyGen, setBountyGen] = useState("0.001");
  const [bondGen, setBondGen] = useState("0.0002");

  const [targetClaimId, setTargetClaimId] = useState<number>(claims.find((c) => c.claim.status === "OPEN")?.claim.claim_id ?? 1);
  const [coAmountGen, setCoAmountGen] = useState("0.0005");
  const [reportUrl, setReportUrl] = useState("");
  const [finding, setFinding] = useState<"REPRODUCED" | "FAILED_TO_REPRODUCE">("REPRODUCED");
  const [note, setNote] = useState("");

  const [txState, setTxState] = useState<{ label: string; stage: TxLifecycle; hash?: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const toWei = (genStr: string) => BigInt(Math.round(Number(genStr || "0") * 1e6)) * 1_000_000_000_000n;

  const runAction = async (label: string, fn: (acc: Address) => Promise<{ ok: boolean }>) => {
    setErr(null);
    try {
      if (!wallet) {
        await onConnect();
        return;
      }
      const res = await fn(wallet);
      if (res.ok) await onRefresh();
    } catch (e: any) {
      setErr(e?.message || String(e));
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#16243E] text-[#FBF9F5] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-serif font-semibold">Wallet Studio · genlayer-js v2.2 Fee Estimation & Nested 2-Hop Allocations</h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Every payable write protects native GEN via <code>refundable_balances</code>. Winning verdicts trigger real Type-0 native <code>EthSend</code> payouts.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {wallet && BigInt(refundableWei || 0) > 0n && (
            <button
              onClick={() =>
                runAction("Withdraw Native Refund", (acc) =>
                  sendV2WalletWrite(acc, CONTRACTS_V2.vault, "withdraw_refund", [], {
                    hop1Recipient: acc,
                    onStage: (stage, hash) => setTxState({ label: "Withdraw Refund (EthSend)", stage, hash }),
                  })
                )
              }
              className="bg-emerald-500 hover:bg-emerald-400 text-[#16243E] px-4 py-2 rounded-lg text-xs font-semibold"
            >
              Withdraw {formatGen(refundableWei)}
            </button>
          )}
          {!wallet && (
            <button onClick={onConnect} className="bg-[#C6933E] hover:bg-amber-400 text-[#16243E] px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5">
              <Wallet className="w-4 h-4" /> Connect Wallet
            </button>
          )}
        </div>
      </div>

      {err && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 p-3.5 rounded-xl text-xs flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" /> {err}
        </div>
      )}

      {txState && (
        <div className="bg-[#F6F3EC] border border-[#D9CFAF] p-4 rounded-xl flex items-center justify-between text-xs">
          <span>
            <strong>{txState.label}</strong> — status: <code className="font-semibold text-[#16243E]">{txState.stage}</code>
          </span>
          {txState.hash && (
            <a href={explorerTx(txState.hash)} target="_blank" rel="noopener noreferrer" className="text-[#1B7A5A] font-medium hover:underline inline-flex items-center gap-1">
              Explorer <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Create Claim */}
        <div className="bg-white border border-[#E4DEC9] rounded-2xl p-6 space-y-3">
          <h3 className="text-lg font-serif font-semibold text-[#16243E]">1. Create Payable Benchmark Claim</h3>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Claim title (e.g. FlashAttention-2 BERT-large)" className="w-full border border-[#E4DEC9] rounded-lg px-3 py-2 text-sm" />
          <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="Domain" className="w-full border border-[#E4DEC9] rounded-lg px-3 py-2 text-sm" />
          <input value={baselineUrl} onChange={(e) => setBaselineUrl(e.target.value)} placeholder="Immutable baseline URL (40-hex GitHub raw, arXiv vN, npm, Wayback id_, Wiki oldid)" className="w-full border border-[#E4DEC9] rounded-lg px-3 py-2 text-sm" />
          {baselineUrl && !validateImmutableUrl(baselineUrl) && (
            <p className="text-[11px] text-amber-800">Note: Mutable URLs are safely rejected on-chain and credited to your refundable balance (0 wei stranded).</p>
          )}
          <textarea value={spec} onChange={(e) => setSpec(e.target.value)} rows={2} placeholder="Falsifiable protocol & target metric spec" className="w-full border border-[#E4DEC9] rounded-lg px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] text-slate-500">Initial Bounty (GEN)</label>
              <input value={bountyGen} onChange={(e) => setBountyGen(e.target.value)} className="w-full border border-[#E4DEC9] rounded-lg px-3 py-1.5 text-sm mt-0.5" />
            </div>
            <div>
              <label className="text-[11px] text-slate-500">Anti-Spam Bond (GEN)</label>
              <input value={bondGen} onChange={(e) => setBondGen(e.target.value)} className="w-full border border-[#E4DEC9] rounded-lg px-3 py-1.5 text-sm mt-0.5" />
            </div>
          </div>
          <button
            onClick={() =>
              runAction("Create Payable Claim", (acc) =>
                sendV2WalletWrite(
                  acc,
                  CONTRACTS_V2.vault,
                  "create_claim",
                  [title, domain, baselineUrl, spec, toWei(bondGen), 86400n, 300n, 600n],
                  {
                    value: toWei(bountyGen),
                    onStage: (stage, hash) => setTxState({ label: "create_claim (payable)", stage, hash }),
                  }
                )
              )
            }
            className="w-full bg-[#16243E] hover:bg-slate-800 text-white py-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" /> Create Claim ({bountyGen} GEN)
          </button>
        </div>

        {/* Co-Underwrite & Submit Replication */}
        <div className="bg-white border border-[#E4DEC9] rounded-2xl p-6 space-y-4">
          <h3 className="text-lg font-serif font-semibold text-[#16243E]">2. Co-Underwrite or Submit Replication</h3>
          <div>
            <label className="text-[11px] text-slate-500">Target Claim ID</label>
            <input type="number" value={targetClaimId} onChange={(e) => setTargetClaimId(Number(e.target.value))} className="w-full border border-[#E4DEC9] rounded-lg px-3 py-1.5 text-sm mt-0.5" />
          </div>

          <div className="flex gap-2">
            <input value={coAmountGen} onChange={(e) => setCoAmountGen(e.target.value)} placeholder="GEN" className="w-32 border border-[#E4DEC9] rounded-lg px-3 py-2 text-sm" />
            <button
              onClick={() =>
                runAction("Co-Underwrite Claim", (acc) =>
                  sendV2WalletWrite(acc, CONTRACTS_V2.vault, "co_underwrite", [BigInt(targetClaimId)], {
                    value: toWei(coAmountGen),
                    onStage: (stage, hash) => setTxState({ label: "co_underwrite (payable)", stage, hash }),
                  })
                )
              }
              className="flex-1 bg-[#1B7A5A] hover:bg-emerald-800 text-white py-2 rounded-lg text-xs font-semibold"
            >
              Co-Underwrite Claim #{targetClaimId} (+{coAmountGen} GEN)
            </button>
          </div>

          <hr className="border-[#EAE4D3]" />

          <select value={finding} onChange={(e) => setFinding(e.target.value as any)} className="w-full border border-[#E4DEC9] rounded-lg px-3 py-2 text-sm">
            <option value="REPRODUCED">REPRODUCED (Supports Claim)</option>
            <option value="FAILED_TO_REPRODUCE">FAILED_TO_REPRODUCE (Honest Refutation)</option>
          </select>
          <input value={reportUrl} onChange={(e) => setReportUrl(e.target.value)} placeholder="Immutable replication report URL (40-hex GitHub raw, arXiv vN, etc.)" className="w-full border border-[#E4DEC9] rounded-lg px-3 py-2 text-sm" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Concise empirical summary note" className="w-full border border-[#E4DEC9] rounded-lg px-3 py-2 text-sm" />
          <button
            onClick={() =>
              runAction("Submit Replication", (acc) =>
                sendV2WalletWrite(acc, CONTRACTS_V2.vault, "submit_replication", [BigInt(targetClaimId), finding, reportUrl, note], {
                  value: toWei(bondGen),
                  onStage: (stage, hash) => setTxState({ label: "submit_replication (payable)", stage, hash }),
                })
              )
            }
            className="w-full bg-[#B57C2A] hover:bg-amber-700 text-white py-2.5 rounded-lg text-xs font-semibold"
          >
            Stake Bond ({bondGen} GEN) & Submit Replication
          </button>
        </div>
      </div>
    </div>
  );
};
