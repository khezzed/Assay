import { FlaskConical, PlusCircle, BookOpen, Wallet, ArrowUpRight, Loader2 } from "lucide-react";

interface NavbarProps {
  view: "explore" | "detail" | "submit" | "guide";
  onNavigate: (view: "explore" | "submit" | "guide") => void;
  account: string | null;
  balance: number;
  withdrawing: boolean;
  onConnect: () => void;
  onWithdraw: () => void;
}

export function Navbar({
  view,
  onNavigate,
  account,
  balance,
  withdrawing,
  onConnect,
  onWithdraw,
}: NavbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#E7E2D8] bg-[#FBF9F5]/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-8">
          <button
            onClick={() => onNavigate("explore")}
            className="flex items-center gap-2.5 text-left group"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#161A1D] text-[#FBF9F5] transition-transform group-hover:scale-105">
              <FlaskConical className="h-4 w-4" />
            </span>
            <div>
              <span className="font-serif text-xl font-semibold tracking-tight text-[#161A1D]">
                Assay
              </span>
              <span className="ml-2 hidden text-xs text-[#6B7280] sm:inline">
                Empirical Reproducibility
              </span>
            </div>
          </button>

          <nav className="hidden items-center gap-1 md:flex">
            <button
              onClick={() => onNavigate("explore")}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                view === "explore" || view === "detail"
                  ? "bg-[#EFECE4] text-[#161A1D]"
                  : "text-[#5A626A] hover:text-[#161A1D]"
              }`}
            >
              Explore Claims
            </button>
            <button
              onClick={() => onNavigate("submit")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                view === "submit"
                  ? "bg-[#EFECE4] text-[#161A1D]"
                  : "text-[#5A626A] hover:text-[#161A1D]"
              }`}
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Post a Bounty
            </button>
            <button
              onClick={() => onNavigate("guide")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                view === "guide"
                  ? "bg-[#EFECE4] text-[#161A1D]"
                  : "text-[#5A626A] hover:text-[#161A1D]"
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              How It Works
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-1.5 rounded-full border border-[#E7E2D8] bg-white px-2.5 py-1 text-xs text-[#5A626A] sm:flex">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>StudioNet Live</span>
          </div>

          {account && balance > 0 && (
            <button
              onClick={onWithdraw}
              disabled={withdrawing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0D655E] disabled:opacity-60"
            >
              {withdrawing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUpRight className="h-3.5 w-3.5" />}
              Withdraw {balance} cr
            </button>
          )}

          {account ? (
            <div className="inline-flex items-center gap-2 rounded-lg border border-[#D8D1C4] bg-white px-3 py-1.5 text-xs font-mono text-[#161A1D]">
              <Wallet className="h-3.5 w-3.5 text-[#3730A3]" />
              {account.slice(0, 6)}…{account.slice(-4)}
            </div>
          ) : (
            <button
              onClick={onConnect}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#161A1D] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#2B3137] transition-colors"
            >
              <Wallet className="h-3.5 w-3.5" />
              Connect Wallet
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
