# Assay — Empirical Benchmark & Reproducibility Verification on GenLayer

**Live App**: [https://assay-genlayer.vercel.app](https://assay-genlayer.vercel.app)  
**Network**: GenLayer StudioNet (Chain `61999`) · **GenVM Runner**: `py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0` (`v0.4.0`)

**Assay** is an empirical reproducibility verification platform for AI/ML and systems benchmarks. Labs and funders post bounded, falsifiable claims backed by real third-party immutable papers/repositories (`arXiv` versioned records, commit-pinned `raw.githubusercontent.com` files, Wayback `id_` snapshots, and Wikipedia permanent revisions). Independent replicators stake an anti-spam bond and submit pinned reproduction reports. GenLayer validators adjudicate **one narrow qualitative criterion per transaction** (Scope Gate → Protocol Parity → Metric Integrity) with verbatim quotes and SHA-256 slice digests, and a zero-LLM deterministic escrow vault settles bounties and slashes strictly after GenLayer finality (`emit(on="finalized")`).

---

## Architecture

```mermaid
flowchart LR
    Sponsor["Sponsor / Lab"] -->|"1. register_claim()\n[Narrow Judgment #1: Scope Gate]"| CR["ClaimRegistry.py\n(GenVM v0.4.0)"]
    CR -->|"BOUNDED -> OPEN\nVAGUE -> REJECTED"| RE["ReplicationEscrow.py\n(Pure Deterministic u256)"]
    Sponsor -->|"2. fund_bounty()"| RE
    Rep["Independent Replicator"] -->|"3. stake_bond()"| RE
    Rep -->|"4. submit_replication()"| RJ["ReplicationJudge.py\n(GenVM v0.4.0)"]
    RJ -->|"5. judge_protocol_parity()\n[Narrow Judgment #2]"| RJ
    RJ -->|"6. judge_metric_integrity()\n[Narrow Judgment #3]"| RJ
    RJ -->|"7. emit(on='finalized')\nsettle_submission()"| RE
    RJ -->|"7b. emit(on='finalized')\nrecord_claim_outcome()"| CR
    RE -->|"Honest Confirm/Refute -> Bounty + Bond\nDrift/Cherry-Pick -> Bond Slashed\nInsufficient/Stalled -> Bond Returned"| Rep
```

### Design Principles

1. **The model judges; plain code moves money.** `ReplicationEscrow` has zero LLM calls. All payouts, bond slashes, stalled fallbacks, and expired bounty refunds are deterministic `u256` state transitions.
2. **One narrow judgment per transaction.** Broad holistic prompts fail consensus on live networks. Assay isolates Scope Validation (`BOUNDED` / `VAGUE` / `UNVERIFIABLE_SOURCE`), Protocol Parity (`PARITY_MET` / `PARITY_VIOLATED` / `INSUFFICIENT_EVIDENCE`), and Metric Integrity (`CONFIRMED_REPRODUCED` / `CONFIRMED_REFUTED` / `CHERRY_PICKED_OR_INVALID` / `INSUFFICIENT_EVIDENCE`) into separate transactions.
3. **Validators agree on the evidence, not just the enum.** Every validator independently fetches the pinned URL, extracts the identical deterministic ≤5,500-char slice, verifies the leader's SHA-256 slice digest, checks that the leader's verbatim quote exists in its own copy, and checks exact enum agreement.
4. **Truth-aligned incentives.** Both `CONFIRMED_REPRODUCED` and `CONFIRMED_REFUTED` earn the full sponsor bounty plus returned bond — rewarding honest scientific refutation identically to confirmation.
5. **No locked funds.** Every waiting state has a deterministic deadline + grace-period fallback (`resolve_stalled_submission` → `INSUFFICIENT_EVIDENCE` bond return; `refund_expired_bounty` → sponsor refund).

---

## Deployed StudioNet Contracts

| Contract | Role | StudioNet Address | Explorer |
|---|---|---|---|
| **`ClaimRegistry`** | Immutable URL guard, Scope Gate (Judgment #1), frozen `protocol_hash` catalog | `0x3F952FcF04f5014C3A01F9C3fd1F9cd5EB1b62df` | [View on Explorer](https://explorer-studio.genlayer.com/address/0x3F952FcF04f5014C3A01F9C3fd1F9cd5EB1b62df) |
| **`ReplicationEscrow`** | Zero-LLM deterministic `u256` bounty, bond, slash, refund & withdrawal vault | `0x8E5be55b1d09931C3591093Be147A2db4e987126` | [View on Explorer](https://explorer-studio.genlayer.com/address/0x8E5be55b1d09931C3591093Be147A2db4e987126) |
| **`ReplicationJudge`** | 2-stage narrow adjudicator (Protocol Parity + Metric Integrity) & finality callbacks | `0x032e823F538c600B497983B66a21cE96fc2003Bb` | [View on Explorer](https://explorer-studio.genlayer.com/address/0x032e823F538c600B497983B66a21cE96fc2003Bb) |

---

## Live StudioNet Proof Summary (`deploy/proof.json`)

All transactions below are finalized on live StudioNet and independently re-checkable via `npm run verify:proof`:

| Scenario | Contract / Method | Live Outcome | Finalized Tx |
|---|---|---|---|
| **Source Access Probe (4 immutable URLs)** | `SourceProbe.probe_url` | 4/4 HTTP 200 (`karpathy/llm.c`, `arXiv:2309.06180v1`, `arXiv:2205.14135v2`, `EleutherAI/lm-evaluation-harness`) | [`deploy/probe.json`](deploy/probe.json) |
| **Mutable URL Guard Rejection** | `ClaimRegistry.register_claim` | Deterministic revert (`exec_ok=false`) rejecting `master` branch URL | [0xcc27133e…](https://explorer-studio.genlayer.com/transactions/0xcc27133e048dbfce3a2744660ee8cd93e286d234ffc9132fa75da60090f1d9a4) |
| **Vague Claim Scope Rejection** | `ClaimRegistry.register_claim` | `VAGUE` → `REJECTED` before bounty opens (Claims #1 & #2) | [0x71f592a4…](https://explorer-studio.genlayer.com/transactions/0x71f592a45f5f25a6a5ce6cac355727614d9b2dc935dd824a4b14b9e881195c9e) |
| **Bounded Claim Accepted & Funded** | `ClaimRegistry` + `ReplicationEscrow` | `BOUNDED` → `OPEN` + `FUNDED` (`vLLM`, `FlashAttention`, `ResNet`, `llm.c`, `lm-eval`) | [0xf2ad5798…](https://explorer-studio.genlayer.com/transactions/0xf2ad5798c2730466dee6aae85a34300785cdc81f3fcc72d4de98d47afc2675fe) |
| **Insufficient Evidence → Finality Bond Return + Withdraw** | `ReplicationJudge` → `ReplicationEscrow` | `INSUFFICIENT_EVIDENCE` → finality callback refunded `50 cr` & `45 cr` bonds → `withdraw()` finalized | [0x75bbe5d9…](https://explorer-studio.genlayer.com/transactions/0x75bbe5d95f96c0aa8dbafde040685a3e303e41a7932c0c6efb215df80f94f436) / [0x0383bc7b…](https://explorer-studio.genlayer.com/transactions/0x0383bc7b065b95b1a16df53c695f8e982f87abde29936afeea2aa9a4bd6b39ec) |
| **Protocol Parity Violation → Finality Bond Slash** | `ReplicationJudge.judge_protocol_parity` | `PARITY_VIOLATED` on Claim #7 (`ImageNetV2` vs `ResNet` protocol) → `40 cr` bond slashed (`balance=0`) | [0xc1d6de48…](https://explorer-studio.genlayer.com/transactions/0xc1d6de483ed8a503871a10dd4bcdb5bd5d37e5fd11c844ec664ebde95d10b525) |
| **Stalled Fallback + Expired Refund + Sponsor Withdraw** | `ReplicationJudge` + `ReplicationEscrow` + `ClaimRegistry` | `resolve_stalled_submission` → `refund_expired_bounty(300)` → `mark_expired` → `withdraw(300)` | [0x09651948…](https://explorer-studio.genlayer.com/transactions/0x09651948423a5aa98cce4e7fae448d644dcf78164e6ad391e6406e2785dfe9c1) / [0x59f651d9…](https://explorer-studio.genlayer.com/transactions/0x59f651d9c7d8a95a921c11b2de7a635bf9bf57bb2f4b8215b9d99eacf2c05811) |

---

## Setup & Verification

```bash
# Install root + frontend dependencies
npm install
npm --prefix frontend install

# Run local Python unit tests (deterministic URL guards, slicing, 3-contract flows)
npm run test:unit

# Re-verify every contract, state read, and finalized tx in deploy/proof.json against live StudioNet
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

## Honest Limitations & Scope Notes

- **Live vs. Unit-Tested Branches**: On live StudioNet, validators judged 100% real third-party arXiv abstracts and GitHub READMEs (`vLLM`, `llama.cpp`, `FlashAttention`, `FlashAttention-2`, `ResNet`, `ImageNetV2`, `llm.c`, `lm-evaluation-harness`). Because general project READMEs and short arXiv abstracts intentionally omit full multi-seed tables, live Stage 1 parity checks honestly returned `INSUFFICIENT_EVIDENCE` (triggering finality-gated bond return & withdrawal) and `PARITY_VIOLATED` (triggering finality-gated bond slashing), while the Stage 2 `CONFIRMED_REPRODUCED` / `CONFIRMED_REFUTED` full-bounty payout and prompt-injection slash paths are verified in `tests/test_assay_contracts.py` and ready for live submission with dedicated pinned full-log replication reports on Claims #4, #6, #7, #9, and #10.
- **Credit-Unit Escrow**: To avoid StudioNet's known payable-revert value-stranding pitfall and allow 0-GEN StudioNet accounts to test with estimated fees, `ReplicationEscrow` accounts in deterministic `u256` credit units rather than native payable GEN transfers.
- **Browser Wallet Testing**: Live read views load directly from StudioNet without a wallet; write flows (`stake_bond`, `submit_replication`, `register_claim`, `withdraw`) use `genlayer-js` v2.2.0 with EIP-1193 browser wallet popups and require a human to approve signatures in a browser.
