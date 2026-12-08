# Assay v2.0 — Empirical Benchmark & Reproducibility Verification on GenLayer

**Live Workbench**: [https://assay-genlayer.vercel.app](https://assay-genlayer.vercel.app)  
**Network**: GenLayer StudioNet (Chain `61999`) · **GenVM Runner**: `py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0` (`v0.4.0`)

**Assay v2.0 (Milestone 2)** upgrades Assay from credit-unit accounting into a **two-contract native-GEN finality architecture** separating deterministic money (`AssayVaultV2`) from stateless multi-artifact LLM consensus (`AssayOracleV2`), communicating strictly via `emit(on="finalized")` with real Type-0 native `EthSend` payouts (`@gl.evm.contract_interface` `EoaTransfer`).

---

## v2.0 Architecture & Hardening

1. **Two-Contract Separation (`AssayVaultV2` + `AssayOracleV2`)**: `AssayVaultV2` is 100% deterministic (zero LLM calls) and permanently locks `oracle_address` via one-shot `lock_oracle()` with zero owner override/backdoor on callbacks.
2. **Zero-Stranded Safe Payable Guards**: Every `@gl.public.write.payable` method (`create_claim`, `co_underwrite`, `submit_replication`) credits `refundable_balances` on invalid/mutable inputs instead of stranding wei.
3. **Live Conservation Invariant**: `get_conservation_state()` tracks `total_inbound - total_outbound == net_liabilities`, verified live against StudioNet `eth_getBalance` (`3700000000000000 - 2900000000000000 == 800000000000000 == eth_getBalance`, **0 wei drift**).
4. **Multi-Artifact Evidence-Grounded Consensus**: `AssayOracleV2.judge_replication()` cross-verifies BOTH immutable third-party artifacts (baseline + independent report) in `gl.vm.run_nondet`, hashes a combined SHA-256 digest `sha256(baseline_digest|report_digest)`, isolates untrusted text in `<UNTRUSTED_BASELINE_TEXT>` / `<UNTRUSTED_REPORT_TEXT>` tags, and requires validators to independently verify the combined digest, verbatim quote, and exact enum verdict.
5. **New v2 Economics & Native `EthSend` Payouts**: Multi-sponsor `co_underwrite()`, zero-dust pro-rata expiry refunds, anti-spam bond forfeiture into `forfeited_pool` on adversarial/false-alarm submissions, per-submission `stalled_deadline` reclaim (`reclaim_stalled_submission()`), and real Type-0 native `EthSend` payouts via `EoaTransfer(Address(recipient)).emit_transfer(value=u256(amount))`.

---

## Deployed v2.0 StudioNet Contracts

| Contract | Role | StudioNet Address | Explorer |
|---|---|---|---|
| **`AssayVaultV2`** | 100% deterministic native-GEN escrow, co-underwriting, conservation invariant & `EoaTransfer` | `0xff917f8641FC36CA06A1b706A19456951A8FD934` | [View on Explorer](https://explorer-studio.genlayer.com/address/0xff917f8641FC36CA06A1b706A19456951A8FD934) |
| **`AssayOracleV2`** | Stateless multi-artifact LLM consensus oracle (`emit(on="finalized")`) | `0xe7450223073FBaC019a7E735A09CC6D6d063e0E3` | [View on Explorer](https://explorer-studio.genlayer.com/address/0xe7450223073FBaC019a7E735A09CC6D6d063e0E3) |

---

## Live StudioNet Proof (`deploy/proof.json`)

Verified via `npm run verify:proof` (**`codeMismatches=0`, `conservationOk=true`, `23/23` parent + callback + `EthSend` txs `FINALIZED` with `0 failed`**):

| Scenario | Contract / Method | Live Outcome | Finalized Tx |
|---|---|---|---|
| **Mutable URL Safe-Payable Guard + Native Refund** | `AssayVaultV2` | Invalid `master` URL credited `0.0005 GEN` to `refundable_balances` (0 wei stranded) → native `EthSend` withdrawn | [0x09915a3b…](https://explorer-studio.genlayer.com/transactions/0x09915a3ba7f628a3a9d0fb90eb98fa894ed577db2986d81864c1c3bb562bd232) / [0x600ea378…](https://explorer-studio.genlayer.com/transactions/0x600ea378bca9f3c9a39a56b4fbe4736842b16c37f24cdbd6675229b26fbca1cc) |
| **RuleGate Vague Rejection + Native Refund** | `AssayOracleV2` → `AssayVaultV2` | Claim #1 (`VAGUE`) rejected via finality callback `0xc5d24e76…` → `0.0005 GEN` native `EthSend` refunded | [0x7840ed51…](https://explorer-studio.genlayer.com/transactions/0x7840ed5199ca5166af8bb37f29725c723506c5c086f52ecb34eca3c0d9e02562) / [0x4316ea97…](https://explorer-studio.genlayer.com/transactions/0x4316ea9762b61c703035a50b3a4d25c4f7bbd2924e80310216a735b0a82be43b) |
| **Multi-Sponsor Co-Underwriting** | `AssayVaultV2.co_underwrite` | Second sponsor added `+0.0005 GEN` to Claim #2 (`0.0015 GEN` pool) | [0x869f4d98…](https://explorer-studio.genlayer.com/transactions/0x869f4d980c06267043663aa2025f772756b131d7ef5385811795c97187486ec5) |
| **Adversarial Prompt-Injection → Bond Forfeiture** | `AssayOracleV2` → `AssayVaultV2` | Sub #1 (`NVIDIA/garak`) judged `PROTOCOL_VIOLATION` via callback `0xdbd5a7b7…` → `0.0002 GEN` bond forfeited into pool | [0xdd302861…](https://explorer-studio.genlayer.com/transactions/0xdd302861d73f77e2bb5175f47eb45a2dd558004b7dfa4b6f29b79defc0104464) |
| **Multi-Artifact Win + Native `EthSend` Payout** | `AssayOracleV2` → `AssayVaultV2` | Sub #2 (`modded-nanogpt` vs `llm.c` baseline) judged `CONFIRMED_REPRODUCED` via callback `0xeea480fa…` → Claim #2 `REPLICATED`, `0.0019 GEN` native `EthSend` paid | [0xd5cc2f66…](https://explorer-studio.genlayer.com/transactions/0xd5cc2f664ccf863c54bbcc151cb1835f2c59b809efdfcd5e672b5d1a689ebb5c) / [0x1d29ec06…](https://explorer-studio.genlayer.com/transactions/0x1d29ec0621704ac79f2c71f3046457af6a0d80acb218a8632f73053791c30d71) |

---

## Setup & Verification

```bash
npm install
npm --prefix frontend install
npm run test:unit
npm run verify:proof
npm run frontend:dev
```
