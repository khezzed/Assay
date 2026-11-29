# Building a Truth-Aligned Empirical Reproducibility Protocol on GenLayer (GenVM v0.4.0)

Machine learning and systems papers routinely publish headline speedups or accuracy numbers that fail to hold when an independent lab re-runs the experiment. Automating verification of those claims is impossible for a traditional price oracle or deterministic smart contract: reading a single number off a web page misses silent protocol drift (switching `bf16` to `int4`, truncating a dataset, or dropping long prompts) and metric cherry-picking (reporting best-of-5 seeds instead of mean ± std, or claiming a target was met when the log proves the opposite).

**Assay** solves this on GenLayer by separating **narrow qualitative judgment** (GenVM multi-validator LLM consensus) from **deterministic escrow accounting** (zero-LLM `u256` collateral vault). This tutorial walks through the real v0.4.0 Intelligent Contract architecture in this repository.

---

## 1. Pin the GenVM v0.4.0 Runner, Native Typed Storage, and Authoritative Timestamps

Every GenLayer network rejects floating runner aliases (`test`, `latest`). All three Assay contracts begin with the pinned v0.4.0 runner hash verified against StudioNet (`studio.genlayer.com`, chain 61999):

```python
# v0.4.0
# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }
```

Assay stores all structured state in native GenVM typed records using `@gl.storage.allow @dataclass` (`ClaimRecord`, `BountyRecord`, `SubmissionRecord`) inside `TreeMap`s rather than opaque JSON-string blobs, and uses `TreeMap[u256, DynArray[u256]]` to index submissions per claim.

For deadlines and grace periods, contracts never trust a caller-supplied timestamp. Instead, every contract parses GenVM v0.4.0's authoritative transaction timestamp directly from `gl.message.raw.get("datetime", "")`:

```python
def _now_epoch() -> int:
    raw = gl.message.raw
    dt_str = str(raw.get("datetime", "") if isinstance(raw, dict) else "").strip()
    # Parse ISO-8601 UTC datetime into integer epoch seconds
```

---

## 2. Enforce Immutable Evidence Before Any Non-Deterministic Fetch

Consensus fails if validators fetch mutable web pages that change between leader and validator execution. Both `ClaimRegistry` and `ReplicationJudge` enforce a strict deterministic allowlist (including path-traversal and query-string guards) before any `gl.nondet.web.get()` call:

- **GitHub raw files pinned to a 40-hex commit SHA** (`raw.githubusercontent.com/<owner>/<repo>/<40-hex-sha>/<path>`) — branch names like `main` or `master`, `..` traversal, and query strings revert deterministically.
- **Version-pinned arXiv API records** (`export.arxiv.org/api/query?id_list=<id>v<N>`).
- **Internet Archive raw snapshots** (`web.archive.org/web/<14-digit-ts>id_/<url>`), requiring `id_` to strip dynamic toolbars.
- **Wikipedia permanent revisions** (`en.wikipedia.org/w/index.php?title=...&oldid=<digits>`).

Before calling the LLM, deterministic Python code (`_extract_relevant_slice`) bounds the fetched document to 5,500 characters around keyword matches and hashes that exact slice with SHA-256.

---

## 3. One Narrow Judgment Per Transaction + Fail-Closed Evidence Agreement

A common failure mode on live GenLayer networks is asking a single holistic prompt like *"Is this reproduction good?"* — validators disagree and transactions finalize as `UNCERTAIN` or `MAJORITY_DISAGREE`. Assay splits adjudication into three narrow, single-criterion transactions:

1. **`ClaimRegistry.register_claim` (Scope Gate)**: Checks whether the submitted claim is `BOUNDED` and falsifiable against the pinned baseline source, or `VAGUE` / `UNVERIFIABLE_SOURCE`. Vague marketing claims are marked `REJECTED` before any bounty can open, and accepted claims freeze their canonical `protocol_hash`.
2. **`ReplicationJudge.judge_protocol_parity` (Stage 1)**: Checks ONLY whether the replicator's pinned report adheres to the baseline's declared methodology, dataset, and hardware/precision regime (`PARITY_MET` / `PARITY_VIOLATED` / `INSUFFICIENT_EVIDENCE`). Fetched text is wrapped in `<UNTRUSTED_REPORT_TEXT>` delimiters with explicit anti-prompt-injection rules.
3. **`ReplicationJudge.judge_metric_integrity` (Stage 2, gated on `PARITY_MET`)**: Checks ONLY whether the pinned report honestly reports full benchmark results without cherry-picking and agrees with the replicator's declared finding (`CONFIRMED_REPRODUCED` / `CONFIRMED_REFUTED` / `CHERRY_PICKED_OR_INVALID` / `INSUFFICIENT_EVIDENCE`).

In every `gl.vm.run_nondet(leader_fn, validator_fn)` block:
- Both `leader_fn` and `validator_fn` independently fetch the exact same pinned URL and compute the SHA-256 of the extracted slice.
- `leader_fn` fails closed if the model omits a valid verbatim quote from the fetched slice (no silent fallback overwrite).
- `validator_fn` verifies that the leader's SHA-256 slice digest matches its own, verifies that the leader's verbatim quote exists in its own copy of the slice, runs its own LLM judgment, and requires exact enum equality.

---

## 4. Collateral-Conserving, Finality-Gated Escrow & Multi-Message Allocations

`ReplicationEscrow` contains **zero LLM calls** and enforces strict collateral conservation:
- Sponsors and replicators pre-fund their credit balance via `deposit_credits(amount)`.
- `fund_bounty` (sponsor-only) and `stake_bond` debit the caller's deposited balance — attempting to fund or stake more than available balance reverts deterministically.
- `set_judge_address` is one-shot locked (`judge_locked = True`) on both `ClaimRegistry` and `ReplicationEscrow` after wiring.
- `ReplicationJudge` enforces a 1-bond-per-active-submission lock so a single bond can never back two concurrent submissions.

When `ReplicationJudge` reaches a terminal verdict, it emits finality-gated cross-contract callbacks (`on="finalized"`):

```python
escrow = gl.contract.get_at(self.escrow_address)
escrow.emit(on="finalized").settle_submission(
    sub.claim_id,
    submission_id,
    sub.replicator,
    verdict,
)
if verdict in ("CONFIRMED_REPRODUCED", "CONFIRMED_REFUTED"):
    registry = gl.contract.get_at(self.registry_address)
    registry.emit(on="finalized").record_claim_outcome(
        sub.claim_id,
        submission_id,
        sub.replicator,
        verdict,
    )
```

> **GenVM v0.4.0 Multi-Message Fee Allocation Tip**: Because `judge_metric_integrity` conditionally emits to *two* contracts (`ReplicationEscrow` + `ClaimRegistry`), if the dry-run fee estimation happens to take a 1-message branch, StudioNet's `gen_estimateTransactionFees` will only allocate message fees for one recipient. Both `scripts/studionet.ts` and `frontend/src/lib/assayClient.ts` explicitly ensure `messageAllocations` includes both `ReplicationEscrow` and `ClaimRegistry` before signing so dual-emit settlements never revert with `fee no_matching_allocation`.

Because `on="finalized"` waits until GenLayer's native appeal window closes, funds cannot move on a disputed verdict:
- **`CONFIRMED_REPRODUCED` or `CONFIRMED_REFUTED`**: Credits the replicator with `bounty_amount + staked_bond + slashed_pool`. Honest refutation is rewarded identically to confirmation.
- **`PARITY_VIOLATED` or `CHERRY_PICKED_OR_INVALID`**: Slashes the replicator's bond into `slashed_pool` and keeps the bounty open for an honest replicator.
- **`INSUFFICIENT_EVIDENCE` (or `resolve_stalled_submission` after real `deadline + grace`)**: Returns the bond so funds never lock forever. Once no pending submissions remain past `deadline + grace`, `refund_expired_bounty` refunds the sponsor and emits `mark_expired` to `ClaimRegistry`.

---

## 5. Verifying Live StudioNet Proofs

To run the local unit suite and re-verify every deployed contract's bytecode/source parity, live state, and finalized transaction in `deploy/proof.json`:

```bash
npm install
npm run test:unit
npm run verify:proof
```

`verify:proof` connects directly to `https://studio.genlayer.com/api`, checks 100% byte-for-byte `gen_getContractCode` source parity against `contracts/*.py`, verifies every transaction in `deploy/proof.json` is `FINALIZED` with `exec_ok === !expectedRevert`, and asserts live on-chain presence of `REPLICATED`, `REFUTED`, `REJECTED`, `EXPIRED`, `OPEN`, and `STAGE2` outcomes.
