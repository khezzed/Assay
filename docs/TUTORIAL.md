# Building a Truth-Aligned Empirical Reproducibility Protocol on GenLayer (GenVM v0.4.0)

Machine learning and systems papers routinely publish headline speedups or accuracy numbers that fail to hold when an independent lab re-runs the experiment. Automating verification of those claims is impossible for a traditional price oracle or deterministic smart contract: reading a single number off a web page misses silent protocol drift (switching `bf16` to `int4`, truncating a dataset, or dropping long prompts) and metric cherry-picking (reporting best-of-5 seeds instead of mean ± std).

**Assay** solves this on GenLayer by separating **narrow qualitative judgment** (GenVM multi-validator LLM consensus) from **deterministic escrow accounting** (zero-LLM `u256` vault). This tutorial walks through the real v0.4.0 Intelligent Contract architecture in this repository.

---

## 1. Pin the GenVM v0.4.0 Runner and Enforce Immutable Evidence

Every GenLayer network rejects floating runner aliases (`test`, `latest`). All three Assay contracts begin with the pinned v0.4.0 runner hash verified against StudioNet (`studio.genlayer.com`, chain 61999):

```python
# v0.4.0
# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }
```

Consensus fails if validators fetch mutable web pages that change between leader and validator execution. Both `ClaimRegistry` and `ReplicationJudge` enforce a strict deterministic allowlist before any `gl.nondet.web.get()` call:

- **GitHub raw files pinned to a 40-hex commit SHA** (`raw.githubusercontent.com/<owner>/<repo>/<40-hex-sha>/<path>`) — branch names like `main` or `master` revert deterministically.
- **Version-pinned arXiv API records** (`export.arxiv.org/api/query?id_list=<id>v<N>`).
- **Internet Archive raw snapshots** (`web.archive.org/web/<14-digit-ts>id_/<url>`), requiring `id_` to strip dynamic toolbars.
- **Wikipedia permanent revisions** (`en.wikipedia.org/w/index.php?title=...&oldid=<digits>`).

Before calling the LLM, deterministic Python code (`_extract_relevant_slice`) bounds the fetched document to 5,500 characters around keyword matches and hashes that exact slice with SHA-256.

---

## 2. One Narrow Judgment Per Transaction + Evidence Agreement

A common failure mode on live GenLayer networks is asking a single holistic prompt like *"Is this reproduction good?"* — validators disagree and transactions finalize as `UNCERTAIN` or `MAJORITY_DISAGREE`. Assay splits adjudication into three narrow, single-criterion transactions:

1. **`ClaimRegistry.register_claim` (Scope Gate)**: Checks whether the submitted claim is `BOUNDED` and falsifiable against the pinned baseline source, or `VAGUE` / `UNVERIFIABLE_SOURCE`. Vague marketing claims are marked `REJECTED` before any bounty can open, and accepted claims freeze their canonical `protocol_hash`.
2. **`ReplicationJudge.judge_protocol_parity` (Stage 1)**: Checks ONLY whether the replicator's pinned report adheres to the baseline's declared methodology, dataset, and hardware/precision regime (`PARITY_MET` / `PARITY_VIOLATED` / `INSUFFICIENT_EVIDENCE`). Fetched text is wrapped in `<UNTRUSTED_REPORT_TEXT>` delimiters with explicit anti-prompt-injection rules.
3. **`ReplicationJudge.judge_metric_integrity` (Stage 2, gated on `PARITY_MET`)**: Checks ONLY whether the pinned report honestly reports full benchmark results without cherry-picking and agrees with the replicator's declared finding (`CONFIRMED_REPRODUCED` / `CONFIRMED_REFUTED` / `CHERRY_PICKED_OR_INVALID` / `INSUFFICIENT_EVIDENCE`).

In every `gl.vm.run_nondet(leader_fn, validator_fn)` block, validators never do schema-only checks. Each validator independently fetches the exact same pinned URL, verifies the SHA-256 of the extracted slice matches the leader's digest, checks that the leader's verbatim quote exists in its own copy of the slice, runs its own LLM judgment, and requires exact enum equality.

---

## 3. Finality-Gated Settlement and Truth-Aligned Incentives

`ReplicationEscrow` contains **zero LLM calls**. It only accepts settlement callbacks from `ReplicationJudge` emitted with GenLayer's finality gate:

```python
escrow = gl.contract.get_at(self.escrow_address)
escrow.emit(on="finalized").settle_submission(
    u256(int(sub["claim_id"])),
    submission_id,
    sub["replicator"],
    res["verdict"],
)
```

Because `on="finalized"` waits until GenLayer's native appeal window closes, funds cannot move on a disputed verdict. Notice the scientific incentive rule in `settle_submission`:

- **`CONFIRMED_REPRODUCED` or `CONFIRMED_REFUTED`**: Credits the replicator with `bounty_amount + staked_bond + slashed_pool`. Honest refutation is rewarded identically to confirmation.
- **`PARITY_VIOLATED` or `CHERRY_PICKED_OR_INVALID`**: Slashes the replicator's bond into `slashed_pool` and keeps the bounty open for an honest replicator.
- **`INSUFFICIENT_EVIDENCE` (or `resolve_stalled_submission` after `deadline + grace`)**: Returns the bond so funds never lock forever, and after expiry the sponsor can call `refund_expired_bounty()` to recover unclaimed escrow.

---

## 4. Verifying Live StudioNet Proofs

To run the local unit suite and re-verify every live StudioNet transaction and contract state from `deploy/proof.json`:

```bash
npm install
npm run test:unit
npm run verify:proof
```

`verify:proof` connects directly to `https://studio.genlayer.com/api`, queries live state across all three deployed contracts, and confirms every transaction hash in `deploy/proof.json` is finalized on StudioNet.
