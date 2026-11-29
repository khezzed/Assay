import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  AlertTriangle,
  Quote,
  Loader2,
  Play,
  Lock,
  Coins,
  RotateCcw,
} from "lucide-react";
import type { Address } from "viem";
import type { BountyRecord, ClaimRecord, SubmissionRecord, TxTracker } from "../types";
import {
  CONTRACTS,
  STUDIONET_EXPLORER,
  fetchHasBond,
  formatSourceBadge,
  sendWalletWrite,
  validateImmutableUrlClient,
} from "../lib/assayClient";

interface ClaimDetailProps {
  claim: ClaimRecord;
  bounty?: BountyRecord;
  submissions: SubmissionRecord[];
  account: Address | null;
  balance: number;
  onBack: () => void;
  onConnect: () => void;
  onRefresh: () => void;
}

export function ClaimDetail({
  claim,
  bounty,
  submissions,
  account,
  balance,
  onBack,
  onConnect,
  onRefresh,
}: ClaimDetailProps) {
  const [reportUrl, setReportUrl] = useState("");
  const [finding, setFinding] = useState<"REPRODUCED" | "FAILED_TO_REPRODUCE">("REPRODUCED");
  const [fundAmount, setFundAmount] = useState("500");
  const [fundBond, setFundBond] = useState("50");
  const [hasBond, setHasBond] = useState(false);
  const [tx, setTx] = useState<TxTracker | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const src = formatSourceBadge(claim.source_url);
  const urlCheck = reportUrl.trim() ? validateImmutableUrlClient(reportUrl) : null;
  const nowSec = Math.floor(Date.now() / 1000);
  const expiryTs = claim.deadline_ts + claim.grace_secs;
  const isExpiredTime = claim.deadline_ts > 0 && nowSec > expiryTs;
  const isSponsor = Boolean(account && account.toLowerCase() === claim.sponsor.toLowerCase());
  const hasPendingSubs = submissions.some((s) => s.stage !== "FINALIZED" && s.stage !== "FALLBACK_INSUFFICIENT");

  useEffect(() => {
    if (account && claim.status === "OPEN") {
      fetchHasBond(claim.claim_id, account).then(setHasBond).catch(() => setHasBond(false));
    } else {
      setHasBond(false);
    }
  }, [account, claim.claim_id, claim.status]);

  async function runAction(
    label: string,
    contract: Address,
    fn: string,
    args: any[],
    afterSuccess?: () => void
  ) {
    if (!account) {
      onConnect();
      return;
    }
    setErrorMsg(null);
    setTx({ label, stage: "submitted" });
    try {
      const res = await sendWalletWrite(account, contract, fn, args, label, (stage, hash) => {
        setTx({ label, stage, hash });
      });
      if (!res.ok) {
        setErrorMsg("Transaction finalized with a contract error. Check inputs and balance, then try again.");
      } else {
        afterSuccess?.();
        onRefresh();
      }
    } catch (e: any) {
      setTx(null);
      setErrorMsg(e?.shortMessage || e?.message || "Transaction failed");
    }
  }

  async function handleStakeWithCollateral() {
    if (!account || !bounty) return;
    setErrorMsg(null);
    try {
      if (balance < bounty.required_bond) {
        const needed = bounty.required_bond - balance;
        const dep = await sendWalletWrite(
          account,
          CONTRACTS.replicationEscrow,
          "deposit_credits",
          [needed],
          `Deposit ${needed} cr collateral`,
          (stage, hash) => setTx({ label: `Deposit ${needed} cr collateral`, stage, hash })
        );
        if (!dep.ok) {
          setErrorMsg("Collateral deposit failed.");
          return;
        }
      }
      await runAction(
        `Stake ${bounty.required_bond} cr bond`,
        CONTRACTS.replicationEscrow,
        "stake_bond",
        [claim.claim_id],
        () => setHasBond(true)
      );
    } catch (e: any) {
      setTx(null);
      setErrorMsg(e?.shortMessage || e?.message || "Bond stake failed");
    }
  }

  async function handleFundUnfundedClaim() {
    if (!account) return;
    const amt = Number(fundAmount);
    const bnd = Number(fundBond);
    if (amt <= 0 || bnd <= 0) return;
    setErrorMsg(null);
    try {
      if (balance < amt) {
        const needed = amt - balance;
        const dep = await sendWalletWrite(
          account,
          CONTRACTS.replicationEscrow,
          "deposit_credits",
          [needed],
          `Deposit ${needed} cr collateral`,
          (stage, hash) => setTx({ label: `Deposit ${needed} cr collateral`, stage, hash })
        );
        if (!dep.ok) {
          setErrorMsg("Collateral deposit failed.");
          return;
        }
      }
      await runAction(`Fund ${amt} cr bounty`, CONTRACTS.replicationEscrow, "fund_bounty", [
        claim.claim_id,
        amt,
        bnd,
      ]);
    } catch (e: any) {
      setTx(null);
      setErrorMsg(e?.shortMessage || e?.message || "Bounty funding failed");
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <button
        onClick={onBack}
        className="mb-6 inline-flex items-center gap-1.5 text-sm text-[#5A626A] hover:text-[#161A1D]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to all claims
      </button>

      {/* Header */}
      <div className="mb-8 border-b border-[#E7E2D8] pb-6">
        <div className="mb-2 flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#3730A3]">
            {claim.domain}
          </span>
          <span className="text-[#D1C9BC]">•</span>
          <span className="font-mono text-xs text-[#6B7280]">Claim #{claim.claim_id}</span>
          <span className="text-[#D1C9BC]">•</span>
          <span className="rounded-full border border-[#DCD5C7] bg-white px-2.5 py-0.5 text-xs font-medium text-[#161A1D]">
            {claim.status}
          </span>
          {claim.deadline_ts > 0 && (
            <>
              <span className="text-[#D1C9BC]">•</span>
              <span className="text-xs text-[#6B7280]">
                Deadline: {new Date(claim.deadline_ts * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC
              </span>
            </>
          )}
        </div>

        <h1 className="font-serif text-3xl font-medium tracking-tight text-[#161A1D] sm:text-4xl">
          {claim.title}
        </h1>

        <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-[#5A626A]">
          <a
            href={claim.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#DCD5C7] bg-white px-3 py-1.5 font-mono text-[#161A1D] hover:border-[#3730A3] hover:text-[#3730A3]"
          >
            Pinned Baseline: {src.host} {src.ref}
            <ExternalLink className="h-3 w-3" />
          </a>
          <span className="inline-flex items-center gap-1 font-mono text-[#6B7280]">
            <Lock className="h-3 w-3" />
            Protocol SHA-256: {claim.protocol_hash.slice(0, 16)}…
          </span>
          <a
            href={`${STUDIONET_EXPLORER}/address/${CONTRACTS.claimRegistry}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#3730A3] hover:underline"
          >
            ClaimRegistry on Explorer <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Two-Column Editorial Workspace */}
      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left Column: Paper Claim & Frozen Protocol */}
        <div className="space-y-6 lg:col-span-5">
          <section className="paper-card rounded-xl p-6">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
              Falsifiable Claim Specification
            </h2>

            <dl className="mt-4 space-y-4 text-sm">
              <div>
                <dt className="text-xs font-medium text-[#6B7280]">Benchmark / Workload</dt>
                <dd className="mt-0.5 font-medium text-[#161A1D]">{claim.benchmark_name}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#6B7280]">Target Metric</dt>
                <dd className="mt-1 rounded-lg bg-[#F7F4ED] p-3 font-medium text-[#161A1D]">
                  {claim.target_metric}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#6B7280]">Declared Protocol &amp; Environment</dt>
                <dd className="mt-0.5 leading-relaxed text-[#374151]">{claim.protocol_spec}</dd>
              </div>
            </dl>
          </section>

          {/* Scope Verification Note */}
          <section className="paper-card rounded-xl p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                Scope Gate Verification
              </h2>
              <span className="rounded bg-[#EFECE4] px-2 py-0.5 font-mono text-[11px] font-medium text-[#161A1D]">
                {claim.scope_verdict}
              </span>
            </div>
            <p className="mt-2.5 text-sm text-[#374151]">{claim.scope_reason}</p>
            {claim.scope_quote && (
              <blockquote className="mt-3 border-l-2 border-[#3730A3] bg-[#F7F4ED] px-3.5 py-2.5 text-xs italic text-[#374151]">
                “{claim.scope_quote}”
              </blockquote>
            )}
            {claim.scope_slice_sha256 && (
              <p className="mt-2.5 font-mono text-[11px] text-[#8A929A]">
                Evidence slice SHA-256: {claim.scope_slice_sha256.slice(0, 24)}…
              </p>
            )}
          </section>

          {/* Bounty & Escrow Summary OR Sponsor Fund Panel */}
          {bounty ? (
            <section className="paper-card rounded-xl p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                  Verification Bounty Escrow
                </h2>
                <span className="rounded-full bg-[#EFECE4] px-2.5 py-0.5 text-xs font-medium text-[#161A1D]">
                  {bounty.status}
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-[#F7F4ED] p-3">
                  <div className="text-[11px] text-[#6B7280]">Replicator Reward</div>
                  <div className="mt-0.5 font-mono text-lg font-semibold text-[#161A1D]">
                    {bounty.bounty_amount + bounty.slashed_pool} cr
                  </div>
                </div>
                <div className="rounded-lg bg-[#F7F4ED] p-3">
                  <div className="text-[11px] text-[#6B7280]">Anti-Spam Bond</div>
                  <div className="mt-0.5 font-mono text-lg font-semibold text-[#161A1D]">
                    {bounty.required_bond} cr
                  </div>
                </div>
              </div>
              {bounty.winner && (
                <p className="mt-3 rounded bg-teal-50 px-3 py-2 font-mono text-[11px] text-teal-900">
                  Winner: {bounty.winner.slice(0, 8)}…{bounty.winner.slice(-6)} ({bounty.settlement_outcome})
                </p>
              )}
              <p className="mt-3 text-xs leading-relaxed text-[#5A626A]">
                Honest verification pays the full reward plus your returned bond — whether you{" "}
                <strong className="text-[#161A1D]">confirm</strong> or{" "}
                <strong className="text-[#161A1D]">refute</strong> the claim. Protocol drift or
                metric misrepresentation slashes the bond into the reward pool.
              </p>

              {/* Expired Bounty Refund Action */}
              {bounty.status === "FUNDED" && isExpiredTime && (
                <div className="mt-4 border-t border-[#EFECE4] pt-4">
                  <button
                    disabled={hasPendingSubs}
                    onClick={() =>
                      runAction(
                        `Refund expired bounty #${claim.claim_id}`,
                        CONTRACTS.replicationEscrow,
                        "refund_expired_bounty",
                        [claim.claim_id]
                      )
                    }
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 text-xs font-medium text-[#161A1D] hover:border-[#3730A3] disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {hasPendingSubs
                      ? "Resolve Stalled Audits First to Refund"
                      : "Refund Expired Bounty to Sponsor"}
                  </button>
                </div>
              )}
            </section>
          ) : claim.status === "OPEN" && isSponsor ? (
            <section className="paper-card rounded-xl p-6">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#3730A3]">
                <Coins className="h-3.5 w-3.5" />
                Fund Your Open Claim
              </h2>
              <p className="mt-1.5 text-xs text-[#5A626A]">
                This claim passed the Scope Gate and is ready for bounty funding.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min={1}
                  value={fundAmount}
                  onChange={(e) => setFundAmount(e.target.value)}
                  placeholder="Bounty (cr)"
                  className="rounded-lg border border-[#DCD5C7] bg-white px-3 py-1.5 font-mono text-xs"
                />
                <input
                  type="number"
                  min={1}
                  value={fundBond}
                  onChange={(e) => setFundBond(e.target.value)}
                  placeholder="Bond (cr)"
                  className="rounded-lg border border-[#DCD5C7] bg-white px-3 py-1.5 font-mono text-xs"
                />
              </div>
              <button
                onClick={handleFundUnfundedClaim}
                className="mt-3 w-full rounded-lg bg-[#3730A3] px-4 py-2 text-xs font-medium text-white hover:bg-[#312E81]"
              >
                Deposit &amp; Fund Bounty
              </button>
            </section>
          ) : null}
        </div>

        {/* Right Column: Submit Replication + Peer-Review Audit Feed */}
        <div className="space-y-6 lg:col-span-7">
          {/* Live Tx Status Banner */}
          {tx && (
            <div className="rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium text-[#312E81]">
                  {tx.stage === "finalized-success" ? (
                    <CheckCircle2 className="h-4 w-4 text-teal-700" />
                  ) : tx.stage === "finalized-error" ? (
                    <XCircle className="h-4 w-4 text-rose-700" />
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
                    {tx.hash.slice(0, 10)}…
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <p className="mt-1 text-xs text-[#4338CA]">
                {tx.stage === "accepted"
                  ? "Accepted by validator majority — GenLayer native appeal window is active before finality settlement."
                  : "Settlement executes only after GenLayer consensus finality and its native appeal window."}
              </p>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Submit Independent Replication Form (when OPEN & FUNDED & before deadline) */}
          {claim.status === "OPEN" && bounty && bounty.status === "FUNDED" && !isExpiredTime && (
            <section className="paper-card rounded-xl p-6">
              <h2 className="font-serif text-xl font-medium text-[#161A1D]">
                Submit Independent Replication
              </h2>
              <p className="mt-1 text-xs text-[#5A626A]">
                Provide a commit-pinned third-party reproduction report or versioned arXiv audit.
                Validators check protocol parity first, then metric integrity.
              </p>

              <div className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#374151]">
                    Immutable Report URL (GitHub 40-char SHA, arXiv vN, Wayback id_, or Wikipedia oldid)
                  </label>
                  <input
                    type="url"
                    value={reportUrl}
                    onChange={(e) => setReportUrl(e.target.value)}
                    placeholder="https://raw.githubusercontent.com/<org>/<repo>/<40-hex-sha>/report.md"
                    className="mt-1.5 w-full rounded-lg border border-[#DCD5C7] bg-white px-3 py-2 font-mono text-xs text-[#161A1D] focus:border-[#3730A3] focus:outline-none"
                  />
                  {urlCheck && !urlCheck.valid && (
                    <p className="mt-1.5 text-xs text-rose-700">{urlCheck.reason}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#374151]">
                    Observed Empirical Finding
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-3">
                    {(["REPRODUCED", "FAILED_TO_REPRODUCE"] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setFinding(opt)}
                        className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                          finding === opt
                            ? "border-[#3730A3] bg-[#EEF2FF] text-[#312E81]"
                            : "border-[#E7E2D8] bg-white text-[#5A626A] hover:border-[#CFC7B8]"
                        }`}
                      >
                        {opt === "REPRODUCED" ? "Reproduced Baseline" : "Failed to Reproduce"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {!account ? (
                    <button
                      onClick={onConnect}
                      className="rounded-lg bg-[#161A1D] px-4 py-2 text-xs font-medium text-white hover:bg-[#2B3137]"
                    >
                      Connect Wallet to Participate
                    </button>
                  ) : !hasBond ? (
                    <button
                      onClick={handleStakeWithCollateral}
                      className="rounded-lg bg-[#161A1D] px-4 py-2 text-xs font-medium text-white hover:bg-[#2B3137]"
                    >
                      Step 1: {balance < bounty.required_bond ? "Deposit & " : ""}Stake {bounty.required_bond} cr Bond
                    </button>
                  ) : (
                    <button
                      disabled={!urlCheck?.valid}
                      onClick={() =>
                        runAction(
                          "Submit replication report",
                          CONTRACTS.replicationJudge,
                          "submit_replication",
                          [claim.claim_id, reportUrl.trim(), finding],
                          () => setReportUrl("")
                        )
                      }
                      className="rounded-lg bg-[#3730A3] px-4 py-2 text-xs font-medium text-white hover:bg-[#312E81] disabled:opacity-50"
                    >
                      Step 2: Submit Replication Report
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Peer-Review Audit Cards */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-xl font-medium text-[#161A1D]">
                Replication Audits ({submissions.length})
              </h2>
              <a
                href={`${STUDIONET_EXPLORER}/address/${CONTRACTS.replicationJudge}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-[#3730A3] hover:underline"
              >
                ReplicationJudge on Explorer <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            {submissions.length === 0 ? (
              <div className="paper-card rounded-xl p-8 text-center text-sm text-[#6B7280]">
                No independent replication reports have been submitted for this claim yet.
              </div>
            ) : (
              submissions.map((sub) => {
                const repSrc = formatSourceBadge(sub.report_url);
                return (
                  <article key={sub.submission_id} className="paper-card rounded-xl p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-3">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#161A1D]">
                          Audit #{sub.submission_id}
                        </span>
                        <span className="text-[#D1C9BC]">•</span>
                        <span className="font-mono text-[#6B7280]">
                          {sub.replicator.slice(0, 6)}…{sub.replicator.slice(-4)}
                        </span>
                        <span className="rounded bg-[#F3F0E8] px-2 py-0.5 font-medium text-[#374151]">
                          Declared: {sub.claimed_finding}
                        </span>
                      </div>

                      <a
                        href={sub.report_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs text-[#3730A3] hover:underline"
                      >
                        {repSrc.host} {repSrc.ref}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>

                    {/* 3-Step Visual Pipeline */}
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <div className="rounded-lg border border-[#E7E2D8] bg-[#FBF9F5] p-3">
                        <div className="text-[11px] font-medium text-[#6B7280]">1. Protocol Parity</div>
                        <div className="mt-1 font-mono text-xs font-semibold text-[#161A1D]">
                          {sub.parity_verdict || "Awaiting Review"}
                        </div>
                      </div>
                      <div className="rounded-lg border border-[#E7E2D8] bg-[#FBF9F5] p-3">
                        <div className="text-[11px] font-medium text-[#6B7280]">2. Metric Integrity</div>
                        <div className="mt-1 font-mono text-xs font-semibold text-[#161A1D]">
                          {sub.metric_verdict || (sub.stage === "FINALIZED" ? "Skipped" : "Pending Parity")}
                        </div>
                      </div>
                      <div className="rounded-lg border border-[#E7E2D8] bg-[#FBF9F5] p-3">
                        <div className="text-[11px] font-medium text-[#6B7280]">3. Finality Settlement</div>
                        <div className="mt-1 font-mono text-xs font-semibold text-[#0F766E]">
                          {sub.final_outcome || "In Progress"}
                        </div>
                      </div>
                    </div>

                    {/* Validator Audit Quotes + SHA-256 Slice Digests */}
                    {sub.parity_reason && (
                      <div className="mt-4 rounded-lg bg-[#F7F4ED] p-3.5 text-xs">
                        <div className="flex items-center gap-1.5 font-medium text-[#161A1D]">
                          <ShieldCheck className="h-3.5 w-3.5 text-[#3730A3]" />
                          Parity Review: {sub.parity_reason}
                        </div>
                        {sub.parity_quote && (
                          <p className="mt-2 flex items-start gap-1.5 italic text-[#4B5563]">
                            <Quote className="mt-0.5 h-3 w-3 shrink-0 text-[#9CA3AF]" />
                            <span>“{sub.parity_quote}”</span>
                          </p>
                        )}
                        {sub.parity_slice_sha256 && (
                          <p className="mt-2 font-mono text-[10px] text-[#8A929A]">
                            Parity slice SHA-256: {sub.parity_slice_sha256}
                          </p>
                        )}
                      </div>
                    )}

                    {sub.metric_reason && (
                      <div className="mt-3 rounded-lg bg-[#F7F4ED] p-3.5 text-xs">
                        <div className="flex items-center gap-1.5 font-medium text-[#161A1D]">
                          <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E]" />
                          Metric Review: {sub.metric_reason}
                        </div>
                        {sub.metric_quote && (
                          <p className="mt-2 flex items-start gap-1.5 italic text-[#4B5563]">
                            <Quote className="mt-0.5 h-3 w-3 shrink-0 text-[#9CA3AF]" />
                            <span>“{sub.metric_quote}”</span>
                          </p>
                        )}
                        {sub.metric_slice_sha256 && (
                          <p className="mt-2 font-mono text-[10px] text-[#8A929A]">
                            Metric slice SHA-256: {sub.metric_slice_sha256}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Action triggers for pending stages */}
                    {sub.stage === "SUBMITTED" && (
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] pt-3">
                        <span className="inline-flex items-center gap-1 text-xs text-[#6B7280]">
                          <Clock className="h-3.5 w-3.5" />
                          Ready for Stage 1 validator consensus
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() =>
                              runAction(
                                `Judge protocol parity for Audit #${sub.submission_id}`,
                                CONTRACTS.replicationJudge,
                                "judge_protocol_parity",
                                [sub.submission_id]
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#161A1D] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2B3137]"
                          >
                            <Play className="h-3 w-3" />
                            Run Protocol Parity
                          </button>
                          {isExpiredTime && (
                            <button
                              onClick={() =>
                                runAction(
                                  `Resolve stalled Audit #${sub.submission_id}`,
                                  CONTRACTS.replicationJudge,
                                  "resolve_stalled_submission",
                                  [sub.submission_id]
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD5C7] bg-white px-3 py-1.5 text-xs font-medium text-[#161A1D] hover:border-[#3730A3]"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Resolve Stalled
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {sub.stage === "PARITY_JUDGED" && (
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE4] pt-3">
                        <span className="inline-flex items-center gap-1 text-xs text-teal-800">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Parity verified — ready for Stage 2 metric integrity &amp; settlement
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() =>
                              runAction(
                                `Judge metric integrity for Audit #${sub.submission_id}`,
                                CONTRACTS.replicationJudge,
                                "judge_metric_integrity",
                                [sub.submission_id]
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0D655E]"
                          >
                            <Play className="h-3 w-3" />
                            Run Metric Integrity
                          </button>
                          {isExpiredTime && (
                            <button
                              onClick={() =>
                                runAction(
                                  `Resolve stalled Audit #${sub.submission_id}`,
                                  CONTRACTS.replicationJudge,
                                  "resolve_stalled_submission",
                                  [sub.submission_id]
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD5C7] bg-white px-3 py-1.5 text-xs font-medium text-[#161A1D] hover:border-[#3730A3]"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Resolve Stalled
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
