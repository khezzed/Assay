import { useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import type { Address } from "viem";
import type { TxTracker } from "../types";
import {
  CONTRACTS,
  STUDIONET_EXPLORER,
  sendWalletWrite,
  validateImmutableUrlClient,
} from "../lib/assayClient";

interface SubmitClaimProps {
  account: Address | null;
  onConnect: () => void;
  onSuccess: () => void;
}

export function SubmitClaim({ account, onConnect, onSuccess }: SubmitClaimProps) {
  const [title, setTitle] = useState("");
  const [domain, setDomain] = useState("LLM Inference");
  const [sourceUrl, setSourceUrl] = useState("");
  const [benchmarkName, setBenchmarkName] = useState("");
  const [targetMetric, setTargetMetric] = useState("");
  const [protocolSpec, setProtocolSpec] = useState("");
  const [bountyAmount, setBountyAmount] = useState("500");
  const [requiredBond, setRequiredBond] = useState("50");
  const [tx, setTx] = useState<TxTracker | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const urlCheck = sourceUrl.trim() ? validateImmutableUrlClient(sourceUrl) : null;
  const canSubmit =
    title.trim() &&
    benchmarkName.trim() &&
    targetMetric.trim() &&
    protocolSpec.trim() &&
    urlCheck?.valid &&
    Number(bountyAmount) > 0 &&
    Number(requiredBond) > 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!account) {
      onConnect();
      return;
    }
    setErrorMsg(null);
    setTx({ label: "Register & verify claim scope", stage: "submitted" });

    try {
      const deadline = Math.floor(Date.now() / 1000) + 86400 * 30;
      const res = await sendWalletWrite(
        account,
        CONTRACTS.claimRegistry,
        "register_claim",
        [
          title.trim(),
          domain,
          sourceUrl.trim(),
          benchmarkName.trim(),
          targetMetric.trim(),
          protocolSpec.trim(),
          deadline,
          86400,
        ],
        (stage, hash) => setTx({ label: "Register & verify claim scope", stage, hash })
      );

      if (!res.ok) {
        setErrorMsg("Claim registration reverted on-chain. Ensure the URL is immutable and reachable.");
        return;
      }

      onSuccess();
    } catch (err: any) {
      setTx(null);
      setErrorMsg(err?.shortMessage || err?.message || "Failed to register claim");
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="mb-8 border-b border-[#E7E2D8] pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#3730A3]">
          Sponsor a Benchmark Audit
        </p>
        <h1 className="mt-1 font-serif text-3xl font-medium text-[#161A1D]">
          Post a Reproducibility Bounty
        </h1>
        <p className="mt-2 text-sm text-[#5A626A]">
          Every claim passes an automated GenLayer validator scope gate before opening. Vague
          marketing claims are rejected up front; bounded claims freeze their protocol SHA-256 on-chain.
        </p>
      </div>

      {tx && (
        <div className="mb-6 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] p-4 text-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-medium text-[#312E81]">
              {tx.stage === "finalized-success" ? (
                <CheckCircle2 className="h-4 w-4 text-teal-700" />
              ) : (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              <span>
                {tx.label} ({tx.stage})
              </span>
            </div>
            {tx.hash && (
              <a
                href={`${STUDIONET_EXPLORER}/transactions/${tx.hash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-xs text-[#3730A3] underline"
              >
                View Tx <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="mb-6 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="paper-card space-y-6 rounded-xl p-6 sm:p-8">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#374151]">Paper or Release Title</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., FlashAttention-2 Exact IO-Aware Speedup on A100"
              className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 text-sm focus:border-[#3730A3] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151]">Domain</label>
            <select
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 text-sm focus:border-[#3730A3] focus:outline-none"
            >
              <option>LLM Inference</option>
              <option>LLM Training</option>
              <option>Systems / Kernels</option>
              <option>Computer Vision</option>
              <option>Evaluation Frameworks</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#374151]">
            Immutable Third-Party Source URL
          </label>
          <input
            type="url"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            placeholder="https://export.arxiv.org/api/query?id_list=2309.06180v1"
            className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 font-mono text-xs focus:border-[#3730A3] focus:outline-none"
          />
          {urlCheck && (
            <p
              className={`mt-1.5 flex items-center gap-1.5 text-xs ${
                urlCheck.valid ? "text-teal-700" : "text-rose-700"
              }`}
            >
              {urlCheck.valid ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" /> Immutable pinned source format verified
                </>
              ) : (
                urlCheck.reason
              )}
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#374151]">Benchmark / Dataset</label>
            <input
              value={benchmarkName}
              onChange={(e) => setBenchmarkName(e.target.value)}
              placeholder="e.g., ShareGPT LLM Serving (LLaMA-13B)"
              className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 text-sm focus:border-[#3730A3] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151]">Concrete Target Metric</label>
            <input
              value={targetMetric}
              onChange={(e) => setTargetMetric(e.target.value)}
              placeholder="e.g., >= 2.0x throughput over HF baseline"
              className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 text-sm focus:border-[#3730A3] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#374151]">
            Required Protocol, Hardware &amp; Precision Regime
          </label>
          <textarea
            rows={3}
            value={protocolSpec}
            onChange={(e) => setProtocolSpec(e.target.value)}
            placeholder="Specify GPU model, precision (fp16/bf16), dataset split, batching regime, and seed count..."
            className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 text-sm focus:border-[#3730A3] focus:outline-none"
          />
        </div>

        <div className="grid gap-4 border-t border-[#EFECE4] pt-5 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#374151]">
              Planned Bounty Reward (credits)
            </label>
            <input
              type="number"
              min={1}
              value={bountyAmount}
              onChange={(e) => setBountyAmount(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 font-mono text-sm focus:border-[#3730A3] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151]">
              Replicator Anti-Spam Bond (credits)
            </label>
            <input
              type="number"
              min={1}
              value={requiredBond}
              onChange={(e) => setRequiredBond(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 font-mono text-sm focus:border-[#3730A3] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          {!account ? (
            <button
              type="button"
              onClick={onConnect}
              className="rounded-lg bg-[#161A1D] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#2B3137]"
            >
              Connect Wallet to Register
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSubmit || (tx !== null && tx.stage !== "finalized-success" && tx.stage !== "finalized-error")}
              className="rounded-lg bg-[#3730A3] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#312E81] disabled:opacity-50"
            >
              Register &amp; Validate Scope on StudioNet
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
