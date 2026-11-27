# GenLayer Portal Submission Fields — Assay

- **Project Name**: Assay
- **Contribution Type**: Projects / Deployed Contract (+ Public GitHub Repository, Tutorial)
- **One-Liner**: Empirical ML & systems benchmark reproducibility verification on GenLayer using two-stage narrow consensus and finality-gated escrow.
- **Description** (648 characters, <= 1,000 limit):
  > Assay is a reproducibility verification platform for AI/ML and systems benchmarks on GenLayer StudioNet (GenVM v0.4.0). Labs post falsifiable claims anchored to immutable third-party sources (commit-pinned GitHub files, versioned arXiv records, Wayback `id_` snapshots, Wikipedia `oldid`s). Three Intelligent Contracts split qualitative judgment from money: `ClaimRegistry` rejects vague claims up front and freezes protocol hashes; `ReplicationJudge` runs two narrow single-criterion judgments (Protocol Parity, then Metric Integrity) with verbatim quotes and SHA-256 slice digests; `ReplicationEscrow` deterministically settles bounties, bond slashes, stalled fallbacks, and refunds only after GenLayer finality (`emit(on="finalized")`).
- **Live Frontend URL**: `https://assay-genlayer.vercel.app`
- **Public GitHub Repo**: `https://github.com/khezzed/Assay`
- **Contract Explorer Links**:
  - `ClaimRegistry`: `https://explorer-studio.genlayer.com/address/0x3F952FcF04f5014C3A01F9C3fd1F9cd5EB1b62df`
  - `ReplicationEscrow`: `https://explorer-studio.genlayer.com/address/0x8E5be55b1d09931C3591093Be147A2db4e987126`
  - `ReplicationJudge`: `https://explorer-studio.genlayer.com/address/0x032e823F538c600B497983B66a21cE96fc2003Bb`
- **How-To Steps**:
  1. Open `https://assay-genlayer.vercel.app` (no wallet required) to browse live StudioNet benchmark claims, frozen protocol hashes, scope-gate quotes, and finalized replication audits.
  2. Click any open claim (e.g., `llm.c GPT-2 124M` or `vLLM PagedAttention`) to inspect the immutable third-party source and submit a commit-pinned replication report via browser wallet (`Step 1: Stake Bond` → `Step 2: Submit Replication`).
  3. Run `npm install && npm run test:unit && npm run verify:proof` locally to execute the unit tests and independently verify all 40+ finalized StudioNet transactions in `deploy/proof.json`.
- **Expected Outcome**:
  - Mutable URLs revert deterministically; vague claims are marked `REJECTED` (`VAGUE`) up front; bounded claims open with frozen `protocol_hash`; protocol mismatches slash the replicator bond via finality callback; insufficient/stalled submissions deterministically return bonds; expired bounties refund sponsors; and `verify:proof` confirms 100% of manifest transactions as `FINALIZED` on StudioNet.
