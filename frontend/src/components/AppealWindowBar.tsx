import React from "react";
import { CheckCircle2, Clock, ShieldCheck } from "lucide-react";

interface Props {
  status: string; // PENDING_SCOPE | OPEN | REJECTED | REPLICATED | REFUTED | EXPIRED | PENDING_JUDGMENT | FINALIZED
}

const STAGES = [
  { key: "proposed", label: "1. Proposed" },
  { key: "accepted", label: "2. Accepted" },
  { key: "appeal", label: "3. Appeal Window" },
  { key: "finalized", label: "4. Finalized & Settled" },
];

export const AppealWindowBar: React.FC<Props> = ({ status }) => {
  const s = (status || "").toUpperCase();
  let activeIdx = 0;
  if (s === "PENDING_SCOPE" || s === "PENDING_JUDGMENT") activeIdx = 1;
  else if (s === "OPEN") activeIdx = 2;
  else if (["REPLICATED", "REFUTED", "REJECTED", "EXPIRED", "FINALIZED", "RECLAIMED_STALLED"].includes(s)) activeIdx = 3;

  return (
    <div className="bg-[#F6F3EC] border border-[#E4DEC9] rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#16243E] flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#1B7A5A]" />
          GenLayer Native Appeal Window & Finality Gate
        </span>
        <span className="text-[11px] font-mono text-slate-500">emit(on="finalized")</span>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {STAGES.map((st, idx) => {
          const done = idx <= activeIdx;
          return (
            <div
              key={st.key}
              className={`rounded-lg px-3 py-2 border text-xs font-medium flex items-center gap-1.5 ${
                done
                  ? "bg-[#16243E] text-[#FBF9F5] border-[#16243E]"
                  : "bg-white text-slate-400 border-[#E4DEC9]"
              }`}
            >
              {done ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <Clock className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">{st.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
