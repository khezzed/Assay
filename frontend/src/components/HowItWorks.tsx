import { ShieldCheck, Scale, Coins, Lock } from "lucide-react";

export function HowItWorks() {
  const pillars = [
    {
      icon: Lock,
      title: "1. Immutable Third-Party Sources Only",
      body: "Baseline papers and replication logs must resolve to cryptographically pinned URLs (40-hex GitHub commit SHAs, versioned arXiv API records, Wayback id_ snapshots, or Wikipedia oldids). Mutable branch links are rejected on-chain.",
    },
    {
      icon: ShieldCheck,
      title: "2. Two Narrow Consensus Judgments",
      body: "Instead of one broad holistic prompt, Assay splits adjudication into two single-criterion GenVM transactions: Protocol Parity (did the replicator follow hardware, dataset, and precision rules?) and Metric Integrity (full results without cherry-picking or prompt injection). Every validator fetches the URL independently and verifies the verbatim quote and SHA-256 slice digest.",
    },
    {
      icon: Scale,
      title: "3. Incentives Aligned With Truth",
      body: "Replicators earn the full sponsor bounty plus their returned bond for either CONFIRMED_REPRODUCED or CONFIRMED_REFUTED. Honest scientific refutation is rewarded identically to confirmation, while silent config drift or cherry-picking slashes the anti-spam bond.",
    },
    {
      icon: Coins,
      title: "4. Finality-Gated Escrow & Fallbacks",
      body: "All payouts and slashes execute inside a zero-LLM deterministic vault triggered strictly via GenLayer finality callbacks. Every waiting state has a deadline plus grace-period fallback so funds can never lock permanently.",
    },
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <div className="mb-10 border-b border-[#E7E2D8] pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#3730A3]">
          Protocol Design
        </p>
        <h1 className="mt-1 font-serif text-4xl font-medium text-[#161A1D]">
          How Assay verifies empirical benchmarks
        </h1>
        <p className="mt-3 text-base text-[#5A626A]">
          The model judges one narrow qualitative criterion per transaction; deterministic code moves
          money only after GenLayer consensus finality.
        </p>
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        {pillars.map((p) => {
          const Icon = p.icon;
          return (
            <div key={p.title} className="paper-card rounded-xl p-6">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#EEF2FF] text-[#3730A3]">
                <Icon className="h-4 w-4" />
              </div>
              <h2 className="mt-4 font-serif text-xl font-medium text-[#161A1D]">{p.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-[#5A626A]">{p.body}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
