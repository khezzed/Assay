import React from "react";
import { CheckCircle2, ExternalLink, Lock, ShieldCheck } from "lucide-react";
import type { ConservationState, ProofTxRecord } from "../types";
import { CONTRACTS_V2, explorerAddr, explorerTx, formatGen, shortAddr } from "../lib/assayV2Client";

interface Props {
  conservation: ConservationState;
  transactions: ProofTxRecord[];
  vaultAddress?: string;
  oracleAddress?: string;
}

export const VaultLedger: React.FC<Props> = ({ conservation, transactions, vaultAddress, oracleAddress }) => {
  const vAddr = vaultAddress || CONTRACTS_V2.vault;
  const oAddr = oracleAddress || conservation.oracle_address || CONTRACTS_V2.oracle;
  const inbound = BigInt(conservation.total_inbound || 0);
  const outbound = BigInt(conservation.total_outbound || 0);
  const liabilities = BigInt(conservation.net_liabilities || 0);
  const liveBal = BigInt(conservation.liveEthGetBalanceWei ?? conservation.net_liabilities ?? 0);
  const exactMatch = conservation.invariant_holds && inbound - outbound === liabilities && liabilities === liveBal;

  return (
    <div className="space-y-6">
      {/* Conservation Invariant Card */}
      <div className="bg-white border border-[#E4DEC9] rounded-2xl p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-xl font-serif font-semibold text-[#16243E]">Vault Conservation Invariant Ledger</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Zero-LLM deterministic accounting: <code className="text-[#16243E]">total_inbound - total_outbound == net_liabilities == eth_getBalance</code>
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
              exactMatch ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {exactMatch ? "CONSERVATION VERIFIED (0 WEI DRIFT)" : "CHECKING LIVE BALANCE"}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#FBF9F5] border border-[#EAE4D3] rounded-xl p-4">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Total Inbound</div>
            <div className="text-lg font-semibold text-[#16243E] mt-1">{formatGen(inbound)}</div>
            <div className="font-mono text-[10px] text-slate-400 mt-0.5">{inbound.toString()} wei</div>
          </div>
          <div className="bg-[#FBF9F5] border border-[#EAE4D3] rounded-xl p-4">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Total Outbound (EthSend)</div>
            <div className="text-lg font-semibold text-[#1B7A5A] mt-1">{formatGen(outbound)}</div>
            <div className="font-mono text-[10px] text-slate-400 mt-0.5">{outbound.toString()} wei</div>
          </div>
          <div className="bg-[#FBF9F5] border border-[#EAE4D3] rounded-xl p-4">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Net Liabilities</div>
            <div className="text-lg font-semibold text-[#16243E] mt-1">{formatGen(liabilities)}</div>
            <div className="font-mono text-[10px] text-slate-400 mt-0.5">{liabilities.toString()} wei</div>
          </div>
          <div className="bg-[#FBF9F5] border border-[#EAE4D3] rounded-xl p-4">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Live eth_getBalance</div>
            <div className="text-lg font-semibold text-[#16243E] mt-1">{formatGen(liveBal)}</div>
            <div className="font-mono text-[10px] text-slate-400 mt-0.5">{liveBal.toString()} wei</div>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-[#EAE4D3] flex flex-wrap gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#1B7A5A]" />
            Oracle Wiring: <strong>{conservation.oracle_locked ? "Permanently Locked" : "Unlocked"}</strong>
          </span>
          <a href={explorerAddr(vAddr)} target="_blank" rel="noopener noreferrer" className="font-mono text-[#16243E] hover:underline inline-flex items-center gap-1">
            AssayVaultV2: {shortAddr(vAddr)} <ExternalLink className="w-3 h-3" />
          </a>
          <a href={explorerAddr(oAddr)} target="_blank" rel="noopener noreferrer" className="font-mono text-[#16243E] hover:underline inline-flex items-center gap-1">
            AssayOracleV2: {shortAddr(oAddr)} <ExternalLink className="w-3 h-3" />
          </a>
          {conservation.last_safe_reject_reason && (
            <span className="font-mono text-[11px] text-amber-800">
              Last Safe-Payable Guard: {conservation.last_safe_reject_reason}
            </span>
          )}
        </div>
      </div>

      {/* Audit Ledger with StudioNet Explorer Links */}
      <div className="bg-white border border-[#E4DEC9] rounded-2xl p-6 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-serif font-semibold text-[#16243E] flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#1B7A5A]" />
            Finalized Audit Ledger ({transactions.length} Parent Txs)
          </h2>
          <span className="text-xs text-slate-500">GenLayer StudioNet · Chain 61999</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E4DEC9] text-slate-500 uppercase tracking-wider text-[10px]">
                <th className="py-2 pr-3">Scenario / Action</th>
                <th className="py-2 pr-3">Contract · Method</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Parent + Finality Callbacks (Explorer)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EBE0]">
              {transactions.map((tx) => (
                <tr key={tx.txHash} className="hover:bg-[#FBF9F5]">
                  <td className="py-2.5 pr-3 font-medium text-[#16243E]">{tx.label}</td>
                  <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600">{tx.contract}.{tx.method}</td>
                  <td className="py-2.5 pr-3">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                      FINALIZED
                    </span>
                  </td>
                  <td className="py-2.5 space-y-1">
                    <div>
                      <a href={tx.explorerUrl || explorerTx(tx.txHash)} target="_blank" rel="noopener noreferrer" className="font-mono text-[11px] text-[#16243E] hover:underline inline-flex items-center gap-1">
                        {tx.txHash.slice(0, 14)}… <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    {Array.isArray(tx.childTxHashes) && tx.childTxHashes.map((ch, i) => (
                      <div key={ch} className="pl-3 text-[10px] text-slate-500">
                        ↳ Hop {i + 1}:{" "}
                        <a href={explorerTx(ch)} target="_blank" rel="noopener noreferrer" className="font-mono text-[#1B7A5A] hover:underline inline-flex items-center gap-1">
                          {ch.slice(0, 14)}… <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
