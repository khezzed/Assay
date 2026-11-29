# GenLayer Portal Submission Fields — Assay

- **Project Name**: Assay
- **Contribution Type**: Projects / Deployed Contract (+ Public GitHub Repository, Tutorial)
- **One-Liner**: Empirical ML & systems benchmark reproducibility verification on GenLayer using two-stage narrow consensus and finality-gated escrow.
- **Description** (716 characters, <= 1,000 limit):
  > Assay is an empirical reproducibility verification platform for AI/ML and systems benchmarks on GenLayer StudioNet (GenVM v0.4.0). Labs post falsifiable claims anchored to immutable third-party sources (commit-pinned GitHub files, versioned arXiv records, Wayback `id_` snapshots, Wikipedia `oldid`s). Three hardened Intelligent Contracts split qualitative judgment from money: `ClaimRegistry` rejects vague claims up front and freezes protocol hashes; `ReplicationJudge` runs two narrow single-criterion judgments (Protocol Parity, then Metric Integrity) with fail-closed verbatim quotes and SHA-256 slice digests; `ReplicationEscrow` enforces collateral conservation and settles bounties, slashes, stalled fallbacks, and real-clock expiries strictly after GenLayer finality (`emit(on="finalized")`).
- **Live Frontend URL**: `https://assay-genlayer.vercel.app`
- **Public GitHub Repo**: `https://github.com/khezzed/Assay`
- **Contract Explorer Links**:
  - `ClaimRegistry`: `https://explorer-studio.genlayer.com/address/0x1401e492E0ADA1383ca64BA95ae659be18c9De99`
  - `ReplicationEscrow`: `https://explorer-studio.genlayer.com/address/0x9B0a2Dd763F67578EC829BeE958B0bE934747723`
  - `ReplicationJudge`: `https://explorer-studio.genlayer.com/address/0x16d367137A4216c3E2e3e69cD36049cEa55A5480`
- **How-To Steps**:
  1. Open `https://assay-genlayer.vercel.app` (no wallet required) to browse live StudioNet benchmark claims, frozen protocol hashes, scope-gate quotes, SHA-256 slice digests, and finalized two-stage replication audits (including `REPLICATED` Claim #4, `REFUTED` Claim #8, `EXPIRED` Claim #9, and open bounties #2, #10, #11).
  2. Click any open claim (`llm.c GPT-2 124M`, `vLLM PagedAttention`, or `EleutherAI lm-evaluation-harness`) to inspect the immutable third-party source and submit a commit-pinned replication report via browser wallet (`Deposit & Stake Bond` → `Submit Replication` → `Judge Stage 1 & 2`).
  3. Run `npm install && npm run test:unit && npm run verify:proof` locally to execute the unit suite and verify 100% byte-for-byte on-chain code parity and all 57 finalized StudioNet transactions in `deploy/proof.json`.
- **Expected Outcome**:
  - Mutable URLs and under-collateralized bounty funding revert deterministically; vague claims are rejected up front (`VAGUE`); prompt-injection and misrepresentation submissions are slashed via finality callback (`PARITY_VIOLATED` / `CHERRY_PICKED_OR_INVALID`); both honest confirmations (`CONFIRMED_REPRODUCED`) and honest refutations (`CONFIRMED_REFUTED`) trigger finality-gated full payouts (`bounty + bond + slashed pool`); real-clock stalled/expired claims return bonds and refund sponsors; and `verify:proof` confirms `codeMismatches=0` and `57/57` `FINALIZED` transactions on StudioNet.
