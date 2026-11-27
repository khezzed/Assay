import { useMemo, useState } from "react";
import {
  Search,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  ArrowRight,
  ShieldAlert,
  RefreshCw,
} from "lucide-react";
import type { BountyRecord, ClaimRecord, SubmissionRecord } from "../types";
import { formatSourceBadge } from "../lib/assayClient";

interface ExploreClaimsProps {
  claims: ClaimRecord[];
  bounties: BountyRecord[];
  submissions: SubmissionRecord[];
  loading: boolean;
  onSelectClaim: (claimId: number) => void;
  onOpenSubmit: () => void;
  onRefresh: () => void;
}

function statusMeta(status: string) {
  switch (status) {
    case "OPEN":
      return {
        label: "Open for Replication",
        cls: "bg-amber-50 text-amber-800 border-amber-200",
        icon: Sparkles,
      };
    case "REPLICATED":
      return {
        label: "Reproduced",
        cls: "bg-teal-50 text-teal-800 border-teal-200",
        icon: CheckCircle2,
      };
    case "REFUTED":
      return {
        label: "Refuted",
        cls: "bg-rose-50 text-rose-800 border-rose-200",
        icon: XCircle,
      };
    case "EXPIRED":
      return {
        label: "Expired",
        cls: "bg-stone-100 text-stone-600 border-stone-200",
        icon: Clock,
      };
    default:
      return {
        label: "Scope Rejected",
        cls: "bg-stone-100 text-stone-600 border-stone-200",
        icon: ShieldAlert,
      };
  }
}

export function ExploreClaims({
  claims,
  bounties,
  submissions,
  loading,
  onSelectClaim,
  onOpenSubmit,
  onRefresh,
}: ExploreClaimsProps) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [domainFilter, setDomainFilter] = useState<string>("ALL");

  const bountyMap = useMemo(() => {
    const m = new Map<number, BountyRecord>();
    for (const b of bounties) m.set(b.claim_id, b);
    return m;
  }, [bounties]);

  const subCountMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const s of submissions) m.set(s.claim_id, (m.get(s.claim_id) || 0) + 1);
    return m;
  }, [submissions]);

  const domains = useMemo(() => {
    const set = new Set<string>();
    for (const c of claims) if (c.domain) set.add(c.domain);
    return ["ALL", ...Array.from(set)];
  }, [claims]);

  // By default hide scope-rejected vague drafts unless user explicitly selects "REJECTED"
  const filtered = useMemo(() => {
    return claims
      .filter((c) => {
        if (statusFilter === "ALL" && c.status === "REJECTED") return false;
        if (statusFilter !== "ALL" && c.status !== statusFilter) return false;
        if (domainFilter !== "ALL" && c.domain !== domainFilter) return false;
        if (query.trim()) {
          const q = query.toLowerCase();
          return (
            c.title.toLowerCase().includes(q) ||
            c.benchmark_name.toLowerCase().includes(q) ||
            c.target_metric.toLowerCase().includes(q) ||
            c.domain.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.claim_id - a.claim_id);
  }, [claims, statusFilter, domainFilter, query]);

  const openCount = claims.filter((c) => c.status === "OPEN").length;
  const verifiedCount = claims.filter((c) => c.status === "REPLICATED" || c.status === "REFUTED").length;
  const totalEscrow = bounties
    .filter((b) => b.status === "FUNDED")
    .reduce((acc, b) => acc + b.bounty_amount + b.slashed_pool, 0);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      {/* Editorial Hero */}
      <section className="mb-10 border-b border-[#E7E2D8] pb-10">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#3730A3]">
              Open Empirical Verification
            </p>
            <h1 className="font-serif text-4xl font-medium tracking-tight text-[#161A1D] sm:text-5xl">
              Independent replication for ML &amp; systems benchmarks.
            </h1>
            <p className="mt-4 text-base leading-relaxed text-[#5A626A]">
              Labs and funders post bounded, falsifiable paper claims with escrow bounties.
              Independent replicators submit commit-pinned logs and earn rewards for honest
              verification — whether confirming or refuting the headline result.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <button
              onClick={onOpenSubmit}
              className="inline-flex items-center gap-2 rounded-lg bg-[#161A1D] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#2B3137] transition-colors"
            >
              Post a Reproducibility Bounty
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Clean Editorial Metrics Strip */}
        <div className="mt-8 grid grid-cols-3 gap-4 sm:max-w-xl">
          <div className="rounded-lg border border-[#E7E2D8] bg-white px-4 py-3">
            <div className="text-xs text-[#6B7280]">Open Bounties</div>
            <div className="mt-0.5 font-serif text-2xl font-semibold text-[#161A1D]">
              {openCount}
            </div>
          </div>
          <div className="rounded-lg border border-[#E7E2D8] bg-white px-4 py-3">
            <div className="text-xs text-[#6B7280]">Verified Claims</div>
            <div className="mt-0.5 font-serif text-2xl font-semibold text-[#0F766E]">
              {verifiedCount}
            </div>
          </div>
          <div className="rounded-lg border border-[#E7E2D8] bg-white px-4 py-3">
            <div className="text-xs text-[#6B7280]">Active Pool</div>
            <div className="mt-0.5 font-mono text-xl font-semibold text-[#161A1D]">
              {totalEscrow} <span className="text-xs font-normal text-[#6B7280]">cr</span>
            </div>
          </div>
        </div>
      </section>

      {/* Search & Filter Controls */}
      <section className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A929A]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search papers, benchmarks, or protocols…"
            className="w-full rounded-lg border border-[#DCD5C7] bg-white py-2 pl-9 pr-3 text-sm text-[#161A1D] placeholder:text-[#9CA3AF] focus:border-[#3730A3] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: "ALL", label: "Active & Verified" },
            { id: "OPEN", label: "Open Bounties" },
            { id: "REPLICATED", label: "Reproduced" },
            { id: "REFUTED", label: "Refuted" },
            { id: "EXPIRED", label: "Expired" },
            { id: "REJECTED", label: "Scope Rejected" },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                statusFilter === tab.id
                  ? "bg-[#161A1D] text-white"
                  : "border border-[#E7E2D8] bg-white text-[#5A626A] hover:border-[#CFC7B8]"
              }`}
            >
              {tab.label}
            </button>
          ))}
          <button
            onClick={onRefresh}
            title="Refresh live StudioNet state"
            className="rounded-full border border-[#E7E2D8] bg-white p-1.5 text-[#5A626A] hover:text-[#161A1D]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </section>

      {/* Domain Chips */}
      {domains.length > 2 && (
        <div className="mb-6 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#8A929A]">Domain:</span>
          {domains.map((d) => (
            <button
              key={d}
              onClick={() => setDomainFilter(d)}
              className={`rounded px-2 py-0.5 transition-colors ${
                domainFilter === d
                  ? "bg-[#E8E4FA] font-medium text-[#3730A3]"
                  : "text-[#5A626A] hover:bg-[#EFECE4]"
              }`}
            >
              {d === "ALL" ? "All Domains" : d}
            </button>
          ))}
        </div>
      )}

      {/* Claim Cards Grid */}
      {loading && claims.length === 0 ? (
        <div className="grid gap-5 md:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="paper-card h-56 animate-pulse rounded-xl p-6" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="paper-card rounded-xl p-12 text-center">
          <p className="font-serif text-xl text-[#161A1D]">No benchmark claims match this filter.</p>
          <p className="mt-1 text-sm text-[#6B7280]">
            Try clearing your search or post a new falsifiable reproducibility claim.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {filtered.map((claim) => {
            const meta = statusMeta(claim.status);
            const StatusIcon = meta.icon;
            const bounty = bountyMap.get(claim.claim_id);
            const subCount = subCountMap.get(claim.claim_id) || 0;
            const src = formatSourceBadge(claim.source_url);

            return (
              <article
                key={claim.claim_id}
                onClick={() => onSelectClaim(claim.claim_id)}
                className="paper-card group flex cursor-pointer flex-col justify-between rounded-xl p-6 transition-all"
              >
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium uppercase tracking-wider text-[#6B7280]">
                      {claim.domain}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.cls}`}
                    >
                      <StatusIcon className="h-3 w-3" />
                      {meta.label}
                    </span>
                  </div>

                  <h2 className="font-serif text-xl font-medium leading-snug text-[#161A1D] group-hover:text-[#3730A3] transition-colors">
                    {claim.title}
                  </h2>

                  <div className="mt-3 rounded-lg bg-[#F7F4ED] px-3.5 py-2.5">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                      Target Metric — {claim.benchmark_name}
                    </div>
                    <p className="mt-0.5 text-sm font-medium text-[#161A1D]">
                      {claim.target_metric}
                    </p>
                  </div>

                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-[#5A626A]">
                    <span className="font-medium text-[#161A1D]">Protocol: </span>
                    {claim.protocol_spec}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[#EFECE4] pt-4 text-xs">
                  <div className="flex items-center gap-2 text-[#5A626A]">
                    <span className="inline-flex items-center gap-1 rounded bg-[#F3F0E8] px-2 py-0.5 font-mono text-[11px] text-[#374151]">
                      {src.host} {src.ref}
                      <ExternalLink className="h-2.5 w-2.5" />
                    </span>
                    <span>
                      {subCount} {subCount === 1 ? "audit" : "audits"}
                    </span>
                  </div>

                  {bounty ? (
                    <div className="font-mono font-medium text-[#161A1D]">
                      {bounty.bounty_amount + bounty.slashed_pool} cr
                      <span className="ml-1 font-sans text-[11px] font-normal text-[#6B7280]">
                        bounty
                      </span>
                    </div>
                  ) : (
                    <span className="text-[#8A929A]">Unfunded</span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
