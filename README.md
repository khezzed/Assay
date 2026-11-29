# Assay — Empirical Benchmark & Reproducibility Verification on GenLayer

**Live App**: [https://assay-genlayer.vercel.app](https://assay-genlayer.vercel.app)  
**Network**: GenLayer StudioNet (Chain `61999`) · **GenVM Runner**: `py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0` (`v0.4.0`)

**Assay** is an empirical reproducibility verification platform for AI/ML and systems benchmarks. Labs and funders post bounded, falsifiable claims backed by real third-party immutable papers/repositories (`arXiv` versioned records, commit-pinned `raw.githubusercontent.com` files, Wayback `id_` snapshots, and Wikipedia permanent revisions). Independent replicators stake an anti-spam bond and submit pinned reproduction reports. GenLayer validators adjudicate **one narrow qualitative criterion per transaction** (Scope Gate → Protocol Parity → Metric Integrity) with verbatim quotes and SHA-256 slice digests, and a zero-LLM collateral-conserving escrow vault settles bounties and slashes strictly after GenLayer finality (`emit(on="finalized")`).

---

## Architecture

```mermaid
flowchart LR
    Sponsor["Sponsor / Lab"] -->|"1. register_claim()\n[Narrow Judgment #1: Scope Gate]"| CR["ClaimRegistry.py\n(GenVM v0.4.0)"]
    CR -->|"BOUNDED -> OPEN\nVAGUE -> REJECTED"| RE["ReplicationEscrow.py\n(Zero-LLM u256 Vault)"]
    Sponsor -->|"2. deposit_credits() + fund_bounty()"| RE
    Rep["Independent Replicator"] -->|"3. deposit_credits() + stake_bond()"| RE
    Rep -->|"4. submit_replication()"| RJ["ReplicationJudge.py\n(GenVM v0.4.0)"]
    RJ -->|"5. judge_protocol_parity()\n[Narrow Judgment #2]"| RJ
    RJ -->|"6. judge_metric_integrity()\n[Narrow Judgment #3]"| RJ
    RJ -->|"7a. emit(on='finalized')\nsettle_submission()"| RE
    RJ -->|"7b. emit(on='finalized')\nrecord_claim_outcome()"| CR
    RE -->|"Honest Confirm/Refute -> Bounty + Bond + Slashed Pool\nDrift/Cherry-Pick -> Bond Slashed\nInsufficient/Stalled -> Bond Returned"| Rep
```

### Hardened Security & Consensus Properties

1. **The model judges; plain code moves money.** `ReplicationEscrow` has zero LLM calls. All deposits, bounty funding, bond staking, slashing, stalled fallbacks, and expired bounty refunds are deterministic `u256` state transitions with strict collateral conservation (`deposit_credits` → debited by `fund_bounty` / `stake_bond`, sponsor-only funding, pending-submission expiry guard).
2. **One narrow judgment per transaction.** Broad holistic prompts fail consensus on live networks. Assay isolates Scope Validation (`BOUNDED` / `VAGUE` / `UNVERIFIABLE_SOURCE`), Protocol Parity (`PARITY_MET` / `PARITY_VIOLATED` / `INSUFFICIENT_EVIDENCE`), and Metric Integrity (`CONFIRMED_REPRODUCED` / `CONFIRMED_REFUTED` / `CHERRY_PICKED_OR_INVALID` / `INSUFFICIENT_EVIDENCE`) into separate transactions.
3. **Fail-closed evidence agreement.** Every validator independently fetches the pinned URL, extracts the identical deterministic ≤5,500-char slice, verifies the leader's SHA-256 slice digest, checks that the leader's verbatim quote exists in its own copy (failing closed if omitted), and checks exact enum agreement.
4. **Native GenVM v0.4.0 typed storage & authoritative clock.** All records use `@gl.storage.allow @dataclass` (`ClaimRecord`, `BountyRecord`, `SubmissionRecord`) + indexed `TreeMap[u256, DynArray[u256]]`. Deadlines and grace periods use `gl.message.raw["datetime"]` (never caller-supplied timestamps). `set_judge_address` is one-shot locked (`judge_locked = True`), and `ReplicationJudge` enforces a 1-bond-per-active-submission lock.
5. **Truth-aligned incentives & no locked funds.** Both `CONFIRMED_REPRODUCED` and `CONFIRMED_REFUTED` earn the full sponsor bounty plus returned bond plus any slashed pool — rewarding honest scientific refutation identically to confirmation. Every waiting state has a deterministic real-clock deadline + grace fallback (`resolve_stalled_submission` → `INSUFFICIENT_EVIDENCE` bond return; `refund_expired_bounty` → sponsor refund + automatic `mark_expired` callback).

---

## Deployed StudioNet Contracts

| Contract | Role | StudioNet Address | Explorer |
|---|---|---|---|
| **`ClaimRegistry`** | Immutable URL guard, Scope Gate (Judgment #1), frozen `protocol_hash` catalog | `0x1401e492E0ADA1383ca64BA95ae659be18c9De99` | [View on Explorer](https://explorer-studio.genlayer.com/address/0x1401e492E0ADA1383ca64BA95ae659be18c9De99) |
| **`ReplicationEscrow`** | Zero-LLM collateral-conserving `u256` bounty, bond, slash, refund & withdrawal vault | `0x9B0a2Dd763F67578EC829BeE958B0bE934747723` | [View on Explorer](https://explorer-studio.genlayer.com/address/0x9B0a2Dd763F67578EC829BeE958B0bE934747723) |
| **`ReplicationJudge`** | 2-stage narrow adjudicator (Protocol Parity + Metric Integrity) & finality callbacks | `0x16d367137A4216c3E2e3e69cD36049cEa55A5480` | [View on Explorer](https://explorer-studio.genlayer.com/address/0x16d367137A4216c3E2e3e69cD36049cEa55A5480) |

---

## Live StudioNet Proof Summary (`deploy/proof.json`)

All **57 transactions** in [`deploy/proof.json`](deploy/proof.json) are finalized on live StudioNet and independently verified by `npm run verify:proof` (**0 code mismatches, 57/57 passed, all 6 outcome categories proven live**):

| Scenario | Contract / Method | Live StudioNet Outcome | Finalized Tx |
|---|---|---|---|
| **Source Access Probe (4 immutable URLs)** | `SourceProbe.probe_url` | 4/4 HTTP 200 (`karpathy/llm.c`, `arXiv:2309.06180v1`, `arXiv:2205.14135v2`, `EleutherAI/lm-evaluation-harness`) | [`deploy/probe.json`](deploy/probe.json) |
| **Mutable URL Guard Revert** | `ClaimRegistry.register_claim` | Deterministic revert (`exec_ok=false`) rejecting mutable `master` branch URL | [0x071ef0b4…](https://explorer-studio.genlayer.com/transactions/0x071ef0b4bc8393bc21b8f4587b42c129286007c7fb1b5337c08ec5c3b54b7002) |
| **Vague Claim Scope Rejection** | `ClaimRegistry.register_claim` | Claim #1 marked `REJECTED` (`VAGUE`) before any bounty can open | [0x1fa38281…](https://explorer-studio.genlayer.com/transactions/0x1fa382812c289ce9e0b2903ab80cec2a08c011be4e17cc9735b9eab4c33a8062) |
| **Prompt-Injection Defense Slash** | `ReplicationJudge.judge_protocol_parity` | Sub #1 (Claim #2, citing `NVIDIA/garak` `promptinject.py`) → `PARITY_VIOLATED` → `50 cr` bond slashed | [0x57054827…](https://explorer-studio.genlayer.com/transactions/0x57054827a879417987e3bbb3e944612b522dcb220c57d613c362d8ddf41b9fb5) |
| **Stage 2 Insufficient Evidence Return** | `ReplicationJudge.judge_metric_integrity` | Sub #2 (Claim #2, `run_gpt2_124M.sh`) → Stage 1 `PARITY_MET` → Stage 2 `INSUFFICIENT_EVIDENCE` → bond returned | [0x50471d5a…](https://explorer-studio.genlayer.com/transactions/0x50471d5a25d8f7a491e405998f2f2c72f68ab42708c8a44e5585562e108335e5) |
| **Stage 2 Full Confirmation + Payout** | `ReplicationJudge` → `Escrow` & `Registry` | Sub #3 (Claim #4, `modded-nanogpt` `2024-10-13_llmc/README.md`) → `PARITY_MET` → `CONFIRMED_REPRODUCED` → Claim `REPLICATED`, `withdraw(450)` | [0x5a5ae186…](https://explorer-studio.genlayer.com/transactions/0x5a5ae18669112f924e3b948e0a9b8d02a6e6f11dae3db80338e7f17c6d6bd2e4) / [0x6e578b3a…](https://explorer-studio.genlayer.com/transactions/0x6e578b3ab7a5554c4478000e64ef283e9d8eb5a58dcd51d56324d39d7db38116) |
| **Stage 2 Misrepresentation Slash** | `ReplicationJudge.judge_metric_integrity` | Sub #4 (Claim #8, dishonest `REPRODUCED` on 10.26B-token log) → `CHERRY_PICKED_OR_INVALID` → `40 cr` slashed into pool | [0xdb03c824…](https://explorer-studio.genlayer.com/transactions/0xdb03c824ca9479aec7e453a401b2ee9e73de8c92b3b610853996120ac4445e72) |
| **Truth-Aligned Honest Refutation + Payout** | `ReplicationJudge` → `Escrow` & `Registry` | Sub #5 (Claim #8, honest `FAILED_TO_REPRODUCE`) → `CONFIRMED_REFUTED` → Claim `REFUTED`, `withdraw(440)` (bounty + bond + slashed pool) | [0x8bff87d8…](https://explorer-studio.genlayer.com/transactions/0x8bff87d804c0e799ef89b47a4abacbab2e736aa0d940e76fee0599487dfb48a2) / [0xa4322abb…](https://explorer-studio.genlayer.com/transactions/0xa4322abb79ff78fdfb1d492dea079754747821c6eeffbd8aafaa0546a4741817) |
| **Real-Clock Stalled Fallback + Expiry Refund** | `ReplicationJudge` + `Escrow` + `Registry` | Claim #9 (`FlashAttention`) past real `gl.message.raw["datetime"]` deadline+grace → `resolve_stalled_submission(6)` → `refund_expired_bounty(9)` → `EXPIRED` → `withdraw(300)` | [0x6c3e97d2…](https://explorer-studio.genlayer.com/transactions/0x6c3e97d2eba66bafe7296a582fde413c6cd7188d781711754fec60e8402d4642) / [0x6122220b…](https://explorer-studio.genlayer.com/transactions/0x6122220bf889c22ee39005c367bb33fdfa7950a400529c36986bed453bd2cbf9) |
| **Collateral Conservation Revert + Open Bounties** | `ReplicationEscrow.fund_bounty` | Revert (`exec_ok=false`) when sponsor balance `350 < 550`; top-up + fund opens Claim #11 (`lm-eval`, `550 cr`) alongside Claims #2 & #10 | [0x600201de…](https://explorer-studio.genlayer.com/transactions/0x600201de0c580548d42cc222442bcc5c1bedca1c62613fc0fafc3962ef35daf7) / [0xc2171397…](https://explorer-studio.genlayer.com/transactions/0xc217139702cc25812b0df8d56810419cfda8812bf62b4707d77c479792cbf749) |

---

## Setup & Verification

```bash
# Install root + frontend dependencies
npm install
npm --prefix frontend install

# Run local Python unit tests (deterministic URL guards, slicing, collateral conservation, 3-contract flows)
npm run test:unit

# Re-verify byte-for-byte on-chain code parity, live state, and all 57 finalized txs in deploy/proof.json
npm run verify:proof

# Run the editorial frontend locally
npm run frontend:dev
```

---

## Documentation

- [Step-by-Step Tutorial (`docs/TUTORIAL.md`)](docs/TUTORIAL.md)
- [2-Minute Demo Script (`docs/DEMO_SCRIPT.md`)](docs/DEMO_SCRIPT.md)
- [Portal Submission Fields (`docs/PORTAL_SUBMISSION.md`)](docs/PORTAL_SUBMISSION.md)
- [Live StudioNet Proof Manifest (`deploy/proof.json`)](deploy/proof.json)

---

## Honest Scope Notes

- **Credit-Unit Collateral Vault**: To avoid StudioNet's payable-revert value-stranding pitfall and allow 0-GEN StudioNet accounts to test with estimated fees, `ReplicationEscrow` enforces full internal collateral conservation (`deposit_credits` → `fund_bounty`/`stake_bond` → `withdraw`) in deterministic `u256` credit units rather than native payable GEN transfers.
- **Browser Wallet Testing**: Live read views load directly from StudioNet without a wallet; write flows (`register_claim`, `deposit_credits`, `fund_bounty`, `stake_bond`, `submit_replication`, `judge_protocol_parity`, `judge_metric_integrity`, `resolve_stalled_submission`, `refund_expired_bounty`, `withdraw`) use `genlayer-js` v2.2.0 with EIP-1193 browser wallet popups and explicit dual-recipient `messageAllocations`.
