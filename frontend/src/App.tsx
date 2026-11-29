import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, X, XCircle } from "lucide-react";
import type { Address } from "viem";
import { Navbar } from "./components/Navbar";
import { ExploreClaims } from "./components/ExploreClaims";
import { ClaimDetail } from "./components/ClaimDetail";
import { SubmitClaim } from "./components/SubmitClaim";
import { HowItWorks } from "./components/HowItWorks";
import { ContractsModal } from "./components/ContractsModal";
import {
  CONTRACTS,
  STUDIONET_EXPLORER,
  connectBrowserWallet,
  fetchAllLiveState,
  fetchUserEscrowState,
  loadPendingTx,
  pollTxToFinality,
  savePendingTx,
  sendWalletWrite,
} from "./lib/assayClient";
import type { BountyRecord, ClaimRecord, SubmissionRecord, TxTracker } from "./types";

export default function App() {
  const [view, setView] = useState<"explore" | "detail" | "submit" | "guide">("explore");
  const [selectedClaimId, setSelectedClaimId] = useState<number | null>(null);
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [bounties, setBounties] = useState<BountyRecord[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [account, setAccount] = useState<Address | null>(null);
  const [balance, setBalance] = useState(0);
  const [withdrawing, setWithdrawing] = useState(false);
  const [contractsOpen, setContractsOpen] = useState(false);
  const [resumedTx, setResumedTx] = useState<TxTracker | null>(null);

  const loadLiveState = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAllLiveState();
      setClaims(data.claims);
      setBounties(data.bounties);
      setSubmissions(data.submissions);
    } catch (e) {
      console.error("Failed to fetch StudioNet state:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBalance = useCallback(async (addr: Address) => {
    try {
      const st = await fetchUserEscrowState(addr);
      setBalance(st.balance);
    } catch {
      setBalance(0);
    }
  }, []);

  useEffect(() => {
    loadLiveState();
    const pending = loadPendingTx();
    if (pending && pending.hash && pending.stage !== "finalized-success" && pending.stage !== "finalized-error") {
      setResumedTx(pending);
      pollTxToFinality(pending.hash, pending.label, (stage, hash) => {
        setResumedTx({ label: pending.label, stage, hash });
      })
        .then(() => loadLiveState())
        .catch(() => savePendingTx(null));
    }
  }, [loadLiveState]);

  useEffect(() => {
    if (account) loadBalance(account);
  }, [account, loadBalance]);

  async function handleConnect() {
    try {
      const addr = await connectBrowserWallet();
      setAccount(addr);
    } catch (e: any) {
      alert(e?.message || "Could not connect wallet");
    }
  }

  async function handleWithdraw() {
    if (!account || balance <= 0) return;
    setWithdrawing(true);
    try {
      await sendWalletWrite(account, CONTRACTS.replicationEscrow, "withdraw", [balance], `Withdraw ${balance} cr`);
      await loadBalance(account);
    } catch (e: any) {
      alert(e?.shortMessage || e?.message || "Withdrawal failed");
    } finally {
      setWithdrawing(false);
    }
  }

  const selectedClaim = claims.find((c) => c.claim_id === selectedClaimId);
  const selectedBounty = bounties.find((b) => b.claim_id === selectedClaimId);
  const selectedSubs = submissions.filter((s) => s.claim_id === selectedClaimId);

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar
        view={view}
        onNavigate={(v) => {
          setView(v);
          if (v !== "explore") setSelectedClaimId(null);
        }}
        account={account}
        balance={balance}
        withdrawing={withdrawing}
        onConnect={handleConnect}
        onWithdraw={handleWithdraw}
      />

      {resumedTx && (
        <div className="border-b border-[#C7D2FE] bg-[#EEF2FF]">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 text-xs text-[#312E81] sm:px-6">
            <div className="flex items-center gap-2">
              {resumedTx.stage === "finalized-success" ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" />
              ) : resumedTx.stage === "finalized-error" ? (
                <XCircle className="h-3.5 w-3.5 text-rose-700" />
              ) : (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              <span className="font-medium">
                Resumed tx: {resumedTx.label} (<span className="font-mono">{resumedTx.stage}</span>)
              </span>
              {resumedTx.hash && (
                <a
                  href={`${STUDIONET_EXPLORER}/transactions/${resumedTx.hash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[#3730A3] underline"
                >
                  {resumedTx.hash.slice(0, 10)}… <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            <button
              onClick={() => {
                savePendingTx(null);
                setResumedTx(null);
              }}
              className="rounded p-0.5 text-[#4338CA] hover:bg-[#E0E7FF]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {view === "explore" && (
          <ExploreClaims
            claims={claims}
            bounties={bounties}
            submissions={submissions}
            loading={loading}
            onSelectClaim={(id) => {
              setSelectedClaimId(id);
              setView("detail");
            }}
            onOpenSubmit={() => setView("submit")}
            onRefresh={loadLiveState}
          />
        )}

        {view === "detail" && selectedClaim && (
          <ClaimDetail
            claim={selectedClaim}
            bounty={selectedBounty}
            submissions={selectedSubs}
            account={account}
            balance={balance}
            onBack={() => setView("explore")}
            onConnect={handleConnect}
            onRefresh={() => {
              loadLiveState();
              if (account) loadBalance(account);
            }}
          />
        )}

        {view === "submit" && (
          <SubmitClaim
            account={account}
            balance={balance}
            onConnect={handleConnect}
            onBalanceChange={() => {
              if (account) loadBalance(account);
            }}
            onSuccess={() => {
              loadLiveState();
              setView("explore");
            }}
          />
        )}

        {view === "guide" && <HowItWorks />}
      </main>

      <footer className="mt-16 border-t border-[#E7E2D8] bg-white/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-xs text-[#6B7280] sm:px-6">
          <div>
            <span className="font-serif text-sm font-medium text-[#161A1D]">Assay</span>
            <span className="ml-2">Empirical Benchmark &amp; Reproducibility Verification on GenLayer</span>
          </div>
          <div className="flex items-center gap-4">
            <button
              onClick={() => setContractsOpen(true)}
              className="hover:text-[#161A1D] hover:underline"
            >
              StudioNet Contracts
            </button>
            <a
              href="https://github.com/khezzed/Assay"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#161A1D] hover:underline"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>

      <ContractsModal open={contractsOpen} onClose={() => setContractsOpen(false)} />
    </div>
  );
}
