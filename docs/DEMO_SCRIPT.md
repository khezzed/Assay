# Assay — 2-Minute Demo Script

**Goal**: Show how Assay uses GenLayer's multi-validator LLM consensus to verify empirical ML & systems benchmark claims against real third-party papers/repos, rewarding honest replication (and honest refutation!) while slashing protocol drift.

---

## 0:00 – 0:25 | Product Overview (Explore Claims)
1. Open the live **Assay** web app (no wallet required to inspect live StudioNet state).
2. Point out the editorial research catalog populated live from StudioNet's `ClaimRegistry`, `ReplicationEscrow`, and `ReplicationJudge` contracts.
3. Filter by **Reproduced**, **Refuted**, and **Open Bounties** to show real third-party ML benchmarks (`vLLM PagedAttention`, `ResNet / ImageNetV2`, `karpathy/llm.c`, `EleutherAI lm-evaluation-harness`).

## 0:25 – 0:55 | Inspecting Two-Stage Consensus & Verbatim Quotes
1. Click the **vLLM PagedAttention** claim (`Reproduced`).
2. Highlight the **Frozen Protocol SHA-256** and clickable immutable arXiv source (`2309.06180v1`) plus the **Scope Gate Verification** verbatim quote.
3. Scroll to **Replication Audits**:
   - Show **Audit #1** (`llama.cpp` CPU/quantized mismatch) caught at Stage 1 (`PARITY_VIOLATED`) — bond slashed into the reward pool while the claim stayed open.
   - Show **Audit #2** (`vllm` pinned README) passing Stage 1 (`PARITY_MET`) and Stage 2 (`CONFIRMED_REPRODUCED`) with validator-verified verbatim quotes, triggering finality-gated payout (`bounty + bond + slashed pool`).

## 0:55 – 1:25 | Truth-Aligned Incentives (Honest Refutation)
1. Navigate to the **ImageNet Classifier Validation Accuracy Generalization** claim (`Refuted`, baseline `He et al. arXiv:1512.03385v1`).
2. Show the independent replication citing **Recht et al. (`arXiv:1902.10811v2`)** declaring `FAILED_TO_REPRODUCE`.
3. Explain that validators confirmed both `PARITY_MET` and `CONFIRMED_REFUTED`, paying the full bounty to the replicator — proving Assay rewards scientific truth rather than flattery.

## 1:25 – 2:00 | Live Wallet Interaction & On-Chain Proof Verification
1. Open an **Open Bounty** claim (e.g., `llm.c GPT-2 124M`) and show the **Submit Independent Replication** form:
   - Paste a mutable `master` GitHub URL to show instant client-side immutability rejection (matching the on-chain guard).
   - Paste a valid 40-char commit-pinned URL, connect wallet, stake bond, and submit.
2. Open the subtle footer **StudioNet Contracts** modal to inspect the three deployed contract addresses on the GenLayer Studio Explorer, and mention `npm run verify:proof` for full automated verification of `deploy/proof.json`.
