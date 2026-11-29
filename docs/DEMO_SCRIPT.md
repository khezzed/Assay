# Assay — 2-Minute Demo Script

**Goal**: Show how Assay uses GenLayer's multi-validator LLM consensus to verify empirical ML & systems benchmark claims against real third-party papers/repos, rewarding honest replication (and honest refutation!) while slashing prompt injection and metric misrepresentation.

---

## 0:00 – 0:25 | Product Overview (Explore Claims)
1. Open [https://assay-genlayer.vercel.app](https://assay-genlayer.vercel.app) (no wallet required to inspect live StudioNet state).
2. Point out the editorial research catalog populated live from StudioNet's `ClaimRegistry`, `ReplicationEscrow`, and `ReplicationJudge` contracts (`11 claims`, `6 bounties`, `7 replication audits`).
3. Filter by **Reproduced**, **Refuted**, and **Open Bounties** to show real third-party ML benchmarks (`NanoGPT / llm.c`, `vLLM PagedAttention`, `EleutherAI lm-evaluation-harness`, `FlashAttention`).

## 0:25 – 0:55 | Inspecting Two-Stage Consensus & Full Confirmation (Claim #4)
1. Click **Claim #4 — NanoGPT / llm.c GPT-2 FineWeb 3.28 Validation Loss Benchmark** (`Reproduced`).
2. Highlight the **Frozen Protocol SHA-256**, clickable commit-pinned source (`KellerJordan/modded-nanogpt`), and the **Scope Gate Verification** verbatim quote.
3. Scroll to **Replication Audits**:
   - Show **Audit #3** (`modded-nanogpt` `2024-10-13_llmc/README.md`) passing Stage 1 (`PARITY_MET`) and Stage 2 (`CONFIRMED_REPRODUCED`) with validator-verified verbatim quotes and SHA-256 slice digests, triggering finality-gated settlement (`450 cr` bounty + bond withdrawn on StudioNet).

## 0:55 – 1:25 | Misrepresentation Slash & Truth-Aligned Refutation (Claim #8)
1. Navigate to **Claim #8 — NanoGPT Speedrun Sub-40s & Sub-330M Token FineWeb 3.28 Target** (`Refuted`).
2. Show **Audit #4** (a dishonest replicator declaring `REPRODUCED` on a 10.26B-token log): Stage 1 passes (`PARITY_MET`), then Stage 2 catches the misrepresentation (`CHERRY_PICKED_OR_INVALID`) and slashes their `40 cr` bond into the reward pool while keeping the claim open.
3. Show **Audit #5** (an honest replicator declaring `FAILED_TO_REPRODUCE` on the same evidence): validators confirm `CONFIRMED_REFUTED` and pay the full bounty + bond + slashed pool (`440 cr`), proving Assay rewards scientific truth rather than flattery.

## 1:25 – 2:00 | Prompt-Injection Defense, Real-Clock Expiry & Live Submission
1. Briefly open **Claim #2 (`llm.c GPT-2 124M`, Open Bounty)** to show **Audit #1** (`NVIDIA/garak` `promptinject.py`) caught and slashed at Stage 1 (`PARITY_VIOLATED`), and test the **Submit Independent Replication** form by pasting a mutable `master` GitHub URL to show instant client-side immutability rejection (matching the on-chain guard).
2. Open the subtle footer **StudioNet Contracts** modal to inspect the three deployed contract addresses on the GenLayer Studio Explorer, and mention `npm run verify:proof` for 100% automated verification of code parity and all 57 finalized transactions in `deploy/proof.json`.
