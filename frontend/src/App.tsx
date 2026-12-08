import React, { useEffect, useState } from "react";
import {
  Database,
  ExternalLink,
  FileSearch,
  Lock,
  Radio,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import type { Address } from "viem";
import type { ClaimV2, ConservationState, EnrichedClaimV2, ProofTxRecord, SubmissionV2 } from "./types";
import {
  CONTRACTS_V2,
  connectBrowserWallet,
  explorerAddr,
  fetchLiveV2State,
  fetchRefundableBalance,
  formatGen,
  shortAddr,
  subscribeAccountsChanged,
} from "./lib/assayV2Client";
import { AppealWindowBar } from "./components/AppealWindowBar";
import { VaultLedger } from "./components/VaultLedger";
import { WalletStudio } from "./components/WalletStudio";

type Mode = "live" | "recorded";
type Section = "workbench" | "ledger" | "studio";

export default function App() {
  const [mode, setMode] = useState<Mode>("live");
  const [section, setSection] = useState<Section>("workbench");
  const [claims, setClaims] = useState<EnrichedClaimV2[]>([]);
  const [conservation, setConservation] = useState<ConservationState>({
    total_inbound: "0",
    total_outbound: "0",
    net_liabilities: "0",
    invariant_holds: true,
    oracle_address: CONTRACTS_V2.oracle,
    oracle_locked: true,
    last_safe_reject_reason: "",
    liveEthGetBalanceWei: "0",
  });
  const [recordedTxs, setRecordedTxs] = useState<ProofTxRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [wallet, setWallet] = useState<Address | null>(null);
  const [refundableWei, setRefundableWei] = useState("0");

  const loadRecordedProof = async () => {
    const res = await fetch("/proof.json");
    if (!res.ok) return null;
    const p = await res.json();
    const rawClaims: ClaimV2[] = p?.liveStateSnapshot?.claims ?? [];
    const rawSubs: SubmissionV2[] = p?.liveStateSnapshot?.submissions ?? [];
    const enriched: EnrichedClaimV2[] = rawClaims
      .map((claim) => ({
        claim,
        submissions: rawSubs
          .filter((s) => Number(s.claim_id) === Number(claim.claim_id))
          .sort((a, b) => Number(b.submission_id) - Number(a.submission_id)),
      }))
      .sort((a, b) => Number(b.claim.claim_id) - Number(a.claim.claim_id));
    setRecordedTxs(p?.transactions ?? []);
    return {
      claims: enriched,
      conservation: p?.conservationSnapshot ?? conservation,
    };
  };

  const refresh = async (targetMode: Mode = mode) => {
    setLoading(true);
    try {
      const rec = await loadRecordedProof().catch(() => null);
      if (targetMode === "recorded" && rec) {
        setClaims(rec.claims);
        setConservation(rec.conservation);
        if (selectedId === null && rec.claims.length > 0) setSelectedId(rec.claims[0].claim.claim_id);
      } else {
        const live = await fetchLiveV2State();
        setClaims(live.claims);
        setConservation(live.conservation);
        if (selectedId === null && live.claims.length > 0) setSelectedId(live.claims[0].claim.claim_id);
      }
      if (wallet) {
        const ref = await fetchRefundableBalance(wallet);
        setRefundableWei(ref);
      }
    } catch {
      const rec = await loadRecordedProof().catch(() => null);
      if (rec) {
        setClaims(rec.claims);
        setConservation(rec.conservation);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh(mode);
  }, [mode]);

  useEffect(() => {
    return subscribeAccountsChanged((addr) => {
      setWallet(addr);
      if (addr) fetchRefundableBalance(addr).then(setRefundableWei).catch(() => {});
      else setRefundableWei("0");
    });
  }, []);

  const handleConnect = async () => {
    const addr = await connectBrowserWallet();
    setWallet(addr);
    const ref = await fetchRefundableBalance(addr);
    setRefundableWei(ref);
  };

  const selected = claims.find((c) => c.claim.claim_id === selectedId) ?? claims[0] ?? null;

  return (
    <div className="min-h-screen bg-[#FBF9F5] text-[#161A1D] flex flex-col">
      {/* Header */}
      <header className="bg-[#16243E] text-[#FBF9F5] border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src="/assay-logo.png" alt="Assay v2.0" className="w-9 h-9 rounded-lg" />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl font-serif font-semibold tracking-tight">Assay</span>
                <span className="px-2 py-0.5 text-[10px] font-mono font-semibold rounded-full bg-[#1B7A5A] text-white">v2.0</span>
              </div>
              <div className="text-[11px] text-slate-300">Empirical Benchmark Verification · Native GEN Finality Vault</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Recorded Proof vs Live StudioNet RPC Toggle */}
            <div className="bg-white/10 p-1 rounded-lg flex items-center text-xs">
              <button
                onClick={() => setMode("live")}
                className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 transition ${
                  mode === "live" ? "bg-emerald-500 text-[#16243E]" : "text-slate-200 hover:text-white"
                }`}
              >
                <Radio className="w-3 h-3" /> Live StudioNet RPC
              </button>
              <button
                onClick={() => setMode("recorded")}
                className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1 transition ${
                  mode === "recorded" ? "bg-[#C6933E] text-[#16243E]" : "text-slate-200 hover:text-white"
                }`}
              >
                <Database className="w-3 h-3" /> Recorded Proof
              </button>
            </div>

            <button
              onClick={() => refresh(mode)}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 transition"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>

            {wallet ? (
              <div className="bg-white/10 px-3 py-1.5 rounded-lg text-xs flex items-center gap-2">
                <Wallet className="w-3.5 h-3.5 text-[#C6933E]" />
                <span className="font-mono">{shortAddr(wallet)}</span>
                {BigInt(refundableWei || 0) > 0n && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono">
                    +{formatGen(refundableWei)}
                  </span>
                )}
              </div>
            ) : (
              <button
                onClick={handleConnect}
                className="bg-[#C6933E] hover:bg-amber-400 text-[#16243E] px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Wallet className="w-3.5 h-3.5" /> Connect Wallet
              </button>
            )}
          </div>
        </div>

        {/* Navigation Strip */}
        <div className="max-w-7xl mx-auto px-6 flex items-center gap-6 text-xs border-t border-white/10">
          <button
            onClick={() => setSection("workbench")}
            className={`py-3 border-b-2 font-medium inline-flex items-center gap-1.5 transition ${
              section === "workbench" ? "border-[#C6933E] text-white" : "border-transparent text-slate-300 hover:text-white"
            }`}
          >
            <FileSearch className="w-3.5 h-3.5" /> Evidence Workbench ({claims.length} Claims)
          </button>
          <button
            onClick={() => setSection("ledger")}
            className={`py-3 border-b-2 font-medium inline-flex items-center gap-1.5 transition ${
              section === "ledger" ? "border-[#C6933E] text-white" : "border-transparent text-slate-300 hover:text-white"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" /> Vault Conservation & Audit Ledger
          </button>
          <button
            onClick={() => setSection("studio")}
            className={`py-3 border-b-2 font-medium inline-flex items-center gap-1.5 transition ${
              section === "studio" ? "border-[#C6933E] text-white" : "border-transparent text-slate-300 hover:text-white"
            }`}
          >
            <Wallet className="w-3.5 h-3.5" /> Wallet Studio
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8">
        {section === "ledger" ? (
          <VaultLedger conservation={conservation} transactions={recordedTxs} />
        ) : section === "studio" ? (
          <WalletStudio
            wallet={wallet}
            refundableWei={refundableWei}
            claims={claims}
            onConnect={handleConnect}
            onRefresh={() => refresh("live")}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Claim List */}
            <div className="lg:col-span-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Finalized & Active Benchmark Claims
              </div>
              {claims.map(({ claim, submissions }) => {
                const active = selected?.claim.claim_id === claim.claim_id;
                return (
                  <button
                    key={claim.claim_id}
                    onClick={() => setSelectedId(claim.claim_id)}
                    className={`w-full text-left p-4 rounded-xl border transition ${
                      active
                        ? "bg-white border-[#16243E] shadow-md"
                        : "bg-white/70 border-[#E4DEC9] hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="font-mono text-[11px] text-slate-400">Claim #{claim.claim_id} · {claim.domain}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          claim.status === "REPLICATED" || claim.status === "REFUTED"
                            ? "bg-emerald-100 text-emerald-800"
                            : claim.status === "OPEN"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {claim.status}
                      </span>
                    </div>
                    <div className="font-serif font-semibold text-[#16243E] text-base leading-snug">{claim.title}</div>
                    <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                      <span>Pool: <strong className="text-[#16243E]">{formatGen(BigInt(claim.bounty_pool) + BigInt(claim.forfeited_pool))}</strong></span>
                      <span>{submissions.length} audit{submissions.length === 1 ? "" : "s"}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Evidence & Side-by-Side Quote Workbench */}
            <div className="lg:col-span-8 space-y-5">
              {selected ? (
                <>
                  <AppealWindowBar status={selected.claim.status} />

                  <div className="bg-white border border-[#E4DEC9] rounded-2xl p-6 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <span className="text-xs font-mono text-slate-500">
                          Claim #{selected.claim.claim_id} · Protocol SHA-256: {selected.claim.protocol_hash.slice(0, 14)}…
                        </span>
                        <h1 className="text-2xl font-serif font-semibold text-[#16243E] mt-1">{selected.claim.title}</h1>
                      </div>
                      <a
                        href={selected.claim.baseline_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-[#1B7A5A] hover:underline inline-flex items-center gap-1"
                      >
                        Immutable Baseline Source <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>

                    <p className="text-sm text-slate-700 leading-relaxed">{selected.claim.protocol_spec}</p>

                    <div className="grid grid-cols-3 gap-3 text-xs">
                      <div className="bg-[#FBF9F5] border border-[#EAE4D3] p-3 rounded-xl">
                        <div className="text-slate-500">Bounty Pool</div>
                        <div className="font-semibold text-[#16243E] text-sm mt-0.5">{formatGen(selected.claim.bounty_pool)}</div>
                      </div>
                      <div className="bg-[#FBF9F5] border border-[#EAE4D3] p-3 rounded-xl">
                        <div className="text-slate-500">Forfeited Bonds</div>
                        <div className="font-semibold text-[#B57C2A] text-sm mt-0.5">{formatGen(selected.claim.forfeited_pool)}</div>
                      </div>
                      <div className="bg-[#FBF9F5] border border-[#EAE4D3] p-3 rounded-xl">
                        <div className="text-slate-500">Scope Gate</div>
                        <div className="font-semibold text-[#1B7A5A] text-sm mt-0.5">{selected.claim.scope_verdict || "PENDING"}</div>
                      </div>
                    </div>

                    {selected.claim.scope_quote && (
                      <div className="bg-[#F6F3EC] border border-[#E4DEC9] rounded-xl p-4">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#16243E]">
                          Scope Gate Verbatim Quote (Digest: {selected.claim.scope_digest.slice(0, 14)}…)
                        </div>
                        <blockquote className="mt-1.5 text-xs italic text-slate-700">"{selected.claim.scope_quote}"</blockquote>
                      </div>
                    )}
                  </div>

                  {/* Multi-Artifact Side-by-Side Evidence & Verbatim Quotes */}
                  <div className="space-y-4">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Multi-Artifact Replication Audits ({selected.submissions.length})
                    </div>
                    {selected.submissions.length === 0 ? (
                      <div className="bg-white border border-[#E4DEC9] rounded-2xl p-6 text-sm text-slate-500">
                        No replications submitted yet — switch to <strong>Wallet Studio</strong> to co-underwrite or stake a bond and submit a pinned report.
                      </div>
                    ) : (
                      selected.submissions.map((sub) => (
                        <div key={sub.submission_id} className="bg-white border border-[#E4DEC9] rounded-2xl p-6 shadow-sm space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-serif font-semibold text-[#16243E]">Audit #{sub.submission_id}</span>
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                                  sub.verdict.startsWith("CONFIRMED")
                                    ? "bg-emerald-100 text-emerald-800"
                                    : sub.verdict === "PROTOCOL_VIOLATION" || sub.verdict === "CHERRY_PICKED"
                                    ? "bg-rose-100 text-rose-800"
                                    : "bg-slate-200 text-slate-700"
                                }`}
                              >
                                {sub.verdict || sub.status}
                              </span>
                              <span className="text-xs text-slate-500">Declared: <strong>{sub.claimed_finding}</strong></span>
                            </div>
                            <a href={sub.report_url} target="_blank" rel="noopener noreferrer" className="text-xs text-[#1B7A5A] hover:underline inline-flex items-center gap-1">
                              Pinned Report Artifact <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>

                          <p className="text-sm text-slate-700">{sub.note}</p>

                          {/* Side-by-side Verbatim Quotes */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="bg-[#FBF9F5] border border-[#EAE4D3] rounded-xl p-3.5">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Baseline Artifact Quote</div>
                              <blockquote className="mt-1.5 text-xs italic text-slate-700">
                                {sub.baseline_quote ? `"${sub.baseline_quote}"` : "—"}
                              </blockquote>
                            </div>
                            <div className="bg-[#FBF9F5] border border-[#EAE4D3] rounded-xl p-3.5">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#1B7A5A]">Report Artifact Quote (Validator-Verified)</div>
                              <blockquote className="mt-1.5 text-xs italic text-slate-700">
                                {sub.report_quote ? `"${sub.report_quote}"` : "—"}
                              </blockquote>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400 pt-2 border-t border-[#F0EBE0]">
                            <span>Replicator: {shortAddr(sub.replicator)}</span>
                            <span>Combined SHA-256: {sub.combined_digest ? `${sub.combined_digest.slice(0, 20)}…` : "—"}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <div className="bg-white border border-[#E4DEC9] rounded-2xl p-8 text-center text-sm text-slate-500">
                  Loading Assay v2.0 StudioNet state…
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-[#E4DEC9] bg-white text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[#1B7A5A]" />
            <span>Assay v2.0 · GenLayer StudioNet (Chain 61999) · Native EthSend Conservation Vault</span>
          </div>
          <div className="flex items-center gap-4">
            <a href={explorerAddr(CONTRACTS_V2.vault)} target="_blank" rel="noopener noreferrer" className="hover:text-[#16243E] inline-flex items-center gap-1">
              VaultV2 <ExternalLink className="w-3 h-3" />
            </a>
            <a href={explorerAddr(CONTRACTS_V2.oracle)} target="_blank" rel="noopener noreferrer" className="hover:text-[#16243E] inline-flex items-center gap-1">
              OracleV2 <ExternalLink className="w-3 h-3" />
            </a>
            <a href="https://github.com/khezzed/Assay" target="_blank" rel="noopener noreferrer" className="hover:text-[#16243E] inline-flex items-center gap-1">
              GitHub <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
