import { useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, ShieldCheck, Coins } from "lucide-react";
import type { Address } from "viem";
import type { TxTracker } from "../types";
import {
  CONTRACTS,
  STUDIONET_EXPLORER,
  fetchClaimById,
  fetchClaimCount,
  sendWalletWrite,
  validateImmutableUrlClient,
} from "../lib/assayClient";

interface SubmitClaimProps {
  account: Address | null;
  balance: number;
  onConnect: () => void;
  onSuccess: () => void;
  onBalanceChange: () => void;
}

export function SubmitClaim({
  account,
  balance,
  onConnect,
  onSuccess,
  onBalanceChange,
}: SubmitClaimProps) {
  const [title, setTitle] = useState("");
  const [domain, setDomain] = useState("LLM Inference");
  const [sourceUrl, setSourceUrl] = useState("");
  const [benchmarkName, setBenchmarkName] = useState("");
  const [targetMetric, setTargetMetric] = useState("");
  const [protocolSpec, setProtocolSpec] = useState("");
  const [bountyAmount, setBountyAmount] = useState("500");
  const [requiredBond, setRequiredBond] = useState("50");
  const [durationDays, setDurationDays] = useState("30");
  const [tx, setTx] = useState<TxTracker | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [registeredClaimId, setRegisteredClaimId] = useState<number | null>(null);

  const urlCheck = sourceUrl.trim() ? validateImmutableUrlClient(sourceUrl) : null;
  const bountyNum = Number(bountyAmount);
  const bondNum = Number(requiredBond);
  const canSubmit =
    title.trim() &&
    benchmarkName.trim() &&
    targetMetric.trim() &&
    protocolSpec.trim() &&
    urlCheck?.valid &&
    bountyNum > 0 &&
    bondNum > 0;

  const isBusy = tx !== null && tx.stage !== "finalized-success" && tx.stage !== "finalized-error";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!account) {
      onConnect();
      return;
    }
    setErrorMsg(null);
    setRegisteredClaimId(null);

    try {
      const durationSecs = Math.max(300, Math.floor(Number(durationDays || 30) * 86400));
      const graceSecs = 86400;

      // Step 1: Register claim & pass validator Scope Gate
      setTx({ label: "Step 1/2: Register & validate claim scope", stage: "submitted" });
      const regRes = await sendWalletWrite(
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
          durationSecs,
          graceSecs,
        ],
        "Step 1/2: Register & validate claim scope",
        (stage, hash) => setTx({ label: "Step 1/2: Register & validate claim scope", stage, hash })
      );

      if (!regRes.ok) {
        setErrorMsg("Claim registration reverted on-chain. Ensure the URL is immutable and reachable.");
        return;
      }

      const latestId = await fetchClaimCount();
      const created = await fetchClaimById(latestId);
      if (!created || created.status !== "OPEN") {
        setErrorMsg(
          `Scope Gate rejected this claim as ${created?.scope_verdict || "VAGUE"}: ${
            created?.scope_reason || "Claim lacked concrete falsifiable criteria."
          }`
        );
        return;
      }
      setRegisteredClaimId(latestId);

      // Step 2a: Ensure sponsor has enough deposited collateral in ReplicationEscrow
      if (balance < bountyNum) {
        const needed = bountyNum - balance;
        setTx({ label: `Depositing ${needed} cr collateral`, stage: "submitted" });
        const depRes = await sendWalletWrite(
          account,
          CONTRACTS.replicationEscrow,
          "deposit_credits",
          [needed],
          `Deposit ${needed} cr collateral`,
          (stage, hash) => setTx({ label: `Deposit ${needed} cr collateral`, stage, hash })
        );
        if (!depRes.ok) {
          setErrorMsg("Collateral deposit failed. You can fund this claim from its detail page.");
          return;
        }
        onBalanceChange();
      }

      // Step 2b: Fund bounty in ReplicationEscrow so the claim is immediately active
      setTx({ label: `Step 2/2: Fund ${bountyNum} cr bounty`, stage: "submitted" });
      const fundRes = await sendWalletWrite(
        account,
        CONTRACTS.replicationEscrow,
        "fund_bounty",
        [latestId, bountyNum, bondNum],
        `Step 2/2: Fund ${bountyNum} cr bounty`,
        (stage, hash) => setTx({ label: `Step 2/2: Fund ${bountyNum} cr bounty`, stage, hash })
      );

      if (!fundRes.ok) {
        setErrorMsg(`Claim #${latestId} opened, but bounty funding reverted. You can retry funding on its claim page.`);
        return;
      }

      onBalanceChange();
      onSuccess();
    } catch (err: any) {
      setTx(null);
      setErrorMsg(err?.shortMessage || err?.message || "Failed to post bounty");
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
          Two-step flow: (1) GenLayer validators verify your claim is bounded and falsifiable against
          the pinned source, freezing its protocol SHA-256 on-chain; (2) your collateral funds the
          deterministic bounty vault.
        </p>
      </div>

      {tx && (
        <div className="mb-6 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] p-4 text-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium text-[#312E81]">
              {tx.stage === "finalized-success" ? (
                <CheckCircle2 className="h-4 w-4 text-teal-700" />
              ) : (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              <span>
                {tx.label} — <span className="font-mono text-xs">{tx.stage}</span>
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
          {tx.stage === "accepted" && (
            <p className="mt-1 text-xs text-[#4338CA]">
              Transaction accepted by validator majority — waiting for GenLayer native appeal window to finalize.
            </p>
          )}
        </div>
      )}

      {registeredClaimId && !errorMsg && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 p-4 text-xs text-teal-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Claim #{registeredClaimId} passed the Scope Gate and is now being funded in ReplicationEscrow.</span>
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
              placeholder="e.g., llm.c GPT-2 124M FineWeb-10B Training Run"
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
              <option>Recommender Systems</option>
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
              placeholder="e.g., GPT-2 124M Pretraining on FineWeb 10B"
              className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 text-sm focus:border-[#3730A3] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151]">Concrete Target Metric</label>
            <input
              value={targetMetric}
              onChange={(e) => setTargetMetric(e.target.value)}
              placeholder="e.g., <= 95 min wall-clock on 8xA100 80GB SXM"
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
            placeholder="Specify GPU model, precision (fp16/bf16), dataset split, batching regime, and baseline comparisons..."
            className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 text-sm focus:border-[#3730A3] focus:outline-none"
          />
        </div>

        <div className="grid gap-4 border-t border-[#EFECE4] pt-5 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-[#374151]">
              Bounty Reward (credits)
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
              Anti-Spam Bond (credits)
            </label>
            <input
              type="number"
              min={1}
              value={requiredBond}
              onChange={(e) => setRequiredBond(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 font-mono text-sm focus:border-[#3730A3] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151]">
              Open Window (days)
            </label>
            <input
              type="number"
              min={1}
              value={durationDays}
              onChange={(e) => setDurationDays(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 font-mono text-sm focus:border-[#3730A3] focus:outline-none"
            />
          </div>
        </div>

        {account && (
          <div className="flex items-center justify-between rounded-lg bg-[#F7F4ED] px-3.5 py-2.5 text-xs text-[#5A626A]">
            <span className="inline-flex items-center gap-1.5">
              <Coins className="h-3.5 w-3.5 text-[#3730A3]" />
              Escrow collateral balance: <strong className="font-mono text-[#161A1D]">{balance} cr</strong>
            </span>
            {balance < bountyNum && (
              <span className="text-[#3730A3]">
                Will auto-deposit {bountyNum - balance} cr before funding
              </span>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          {!account ? (
            <button
              type="button"
              onClick={onConnect}
              className="rounded-lg bg-[#161A1D] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#2B3137]"
            >
              Connect Wallet to Register &amp; Fund
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSubmit || isBusy}
              className="rounded-lg bg-[#3730A3] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#312E81] disabled:opacity-50"
            >
              Register &amp; Fund Bounty on StudioNet
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
