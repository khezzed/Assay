import { ExternalLink, X } from "lucide-react";
import { CONTRACTS, STUDIONET_EXPLORER } from "../lib/assayClient";

interface ContractsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ContractsModal({ open, onClose }: ContractsModalProps) {
  if (!open) return null;

  const list = [
    { name: "ClaimRegistry", role: "Scope Gate & Frozen Protocol Catalog", addr: CONTRACTS.claimRegistry },
    { name: "ReplicationJudge", role: "2-Stage Protocol Parity & Metric Integrity", addr: CONTRACTS.replicationJudge },
    { name: "ReplicationEscrow", role: "Deterministic Bounty & Bond Vault", addr: CONTRACTS.replicationEscrow },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[#E7E2D8] bg-[#FBF9F5] p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E7E2D8] pb-3">
          <div>
            <h3 className="font-serif text-lg font-medium text-[#161A1D]">
              StudioNet Intelligent Contracts
            </h3>
            <p className="text-xs text-[#6B7280]">GenLayer StudioNet · Chain 61999 · GenVM v0.4.0</p>
          </div>
          <button onClick={onClose} className="rounded p-1 text-[#6B7280] hover:text-[#161A1D]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {list.map((c) => (
            <div key={c.name} className="rounded-lg border border-[#E7E2D8] bg-white p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#161A1D]">{c.name}</span>
                <a
                  href={`${STUDIONET_EXPLORER}/address/${c.addr}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-[#3730A3] hover:underline"
                >
                  Explorer <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <p className="text-xs text-[#6B7280]">{c.role}</p>
              <p className="mt-1.5 break-all font-mono text-[11px] text-[#374151]">{c.addr}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
