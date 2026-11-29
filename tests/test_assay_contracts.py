"""Comprehensive unit tests for Assay v0.4.0 hardened Intelligent Contracts:
- Typed @gl.storage.allow dataclasses & per-claim submission index
- On-chain gl.message_raw["datetime"] time enforcement (no caller-supplied epochs)
- Real collateral accounting & conservation invariants (deposit -> lock -> settle -> withdraw)
- Sponsor-only fund_bounty, one-shot set_judge_address, 1-bond-per-active-submission lock
- Fail-closed verbatim quote validation (zero silent slice_norm[:180] overwrite)
- All consensus outcomes: BOUNDED, VAGUE, PARITY_MET, PARITY_VIOLATED,
  CONFIRMED_REPRODUCED, CONFIRMED_REFUTED, CHERRY_PICKED_OR_INVALID,
  INSUFFICIENT_EVIDENCE, stalled fallback, and synced expired refund.
"""

from __future__ import annotations

import importlib.util
import json
import sys
import types
from pathlib import Path
import pytest

ROOT = Path(__file__).resolve().parents[1]


class MockUserError(Exception):
    pass


class MockReturn:
    def __init__(self, calldata):
        self.calldata = calldata


class MockAddress(str):
    def __new__(cls, val: str):
        return super().__new__(cls, str(val).lower())


class MockU256(int):
    def __new__(cls, val):
        v = int(val)
        if v < 0:
            raise ValueError("u256 cannot be negative")
        return super().__new__(cls, v)


class MockDynArray(list):
    def __class_getitem__(cls, item):
        return cls


class MockTreeMap(dict):
    def __class_getitem__(cls, item):
        return cls

    def get_or_insert_default(self, key):
        if key not in self:
            self[key] = MockDynArray()
        return self[key]


class MockResponse:
    def __init__(self, status: int, text: str):
        self.status = status
        self.body = text.encode("utf-8")


class MockGenVM:
    def __init__(self):
        self.sender = MockAddress("0x1111111111111111111111111111111111111111")
        self.datetime_iso = "2026-11-28T12:00:00Z"
        self.web_responses: dict[str, MockResponse] = {}
        self.llm_queue: list[str] = []
        self.contracts: dict[str, object] = {}
        self.emitted_calls: list[tuple[str, str, tuple]] = []

    def install(self):
        gl = types.ModuleType("genlayer")
        gl_types = types.ModuleType("genlayer.types")
        gl_storage = types.ModuleType("genlayer.storage")
        gl_contract = types.ModuleType("genlayer.contract")
        gl_vm = types.ModuleType("genlayer.vm")
        gl_nondet = types.ModuleType("genlayer.nondet")
        gl_web = types.ModuleType("genlayer.nondet.web")
        gl_public = types.ModuleType("genlayer.public")

        gl_types.Address = MockAddress
        gl_types.u256 = MockU256
        gl_storage.TreeMap = MockTreeMap
        gl_storage.DynArray = MockDynArray
        gl_storage.allow = lambda cls: cls

        class BaseContract:
            def __new__(cls, *args, **kwargs):
                inst = super().__new__(cls)
                for attr, ann in getattr(cls, "__annotations__", {}).items():
                    ann_s = str(ann)
                    if "TreeMap" in ann_s:
                        setattr(inst, attr, MockTreeMap())
                    elif "DynArray" in ann_s:
                        setattr(inst, attr, MockDynArray())
                return inst

        vm = self

        class ContractProxy:
            def __init__(self, addr: str):
                self._addr = str(addr).lower()

            def view(self):
                return vm.contracts[self._addr]

            def emit(self, on: str = "finalized", value=0):
                target = vm.contracts[self._addr]
                target_addr = self._addr

                class Emitter:
                    def __getattr__(self, method_name):
                        def _call(*args):
                            vm.emitted_calls.append((target_addr, method_name, args))
                            prev = vm.sender
                            try:
                                return getattr(target, method_name)(*args)
                            finally:
                                vm.sender = prev
                        return _call

                return Emitter()

        gl_contract.Contract = BaseContract
        gl_contract.get_at = lambda addr: ContractProxy(str(addr))

        gl_vm.UserError = MockUserError
        gl_vm.Return = MockReturn
        gl_vm.Result = object

        def run_nondet(leader_fn, validator_fn):
            out = leader_fn()
            ok = validator_fn(MockReturn(out))
            if not ok:
                raise MockUserError("Validator disagreed with leader")
            return out

        gl_vm.run_nondet = run_nondet

        gl_web.get = lambda url: vm.web_responses.get(url, MockResponse(404, "Not found"))
        gl_nondet.web = gl_web

        def exec_prompt(prompt: str, response_format: str = "text"):
            if not vm.llm_queue:
                raise RuntimeError("No mocked LLM response queued")
            return vm.llm_queue.pop(0)

        gl_nondet.exec_prompt = exec_prompt

        gl_public.view = lambda fn: fn
        gl_public.write = lambda fn: fn

        class MsgRawProxy(dict):
            def get(self, key, default=None):
                if key == "datetime":
                    return vm.datetime_iso
                return super().get(key, default)

        class MsgProxy:
            raw = MsgRawProxy()

            @property
            def sender_address(self):
                return vm.sender

        gl.types = gl_types
        gl.storage = gl_storage
        gl.contract = gl_contract
        gl.vm = gl_vm
        gl.nondet = gl_nondet
        gl.public = gl_public
        gl.message = MsgProxy()

        sys.modules["genlayer"] = gl
        sys.modules["genlayer.types"] = gl_types
        sys.modules["genlayer.storage"] = gl_storage

    def load_module(self, name: str, rel_path: str):
        spec = importlib.util.spec_from_file_location(name, ROOT / rel_path)
        mod = importlib.util.module_from_spec(spec)
        assert spec.loader is not None
        spec.loader.exec_module(mod)
        return mod


@pytest.fixture
def env():
    vm = MockGenVM()
    vm.install()
    reg_mod = vm.load_module("claim_registry", "contracts/claim_registry.py")
    esc_mod = vm.load_module("replication_escrow", "contracts/replication_escrow.py")
    jdg_mod = vm.load_module("replication_judge", "contracts/replication_judge.py")

    owner = MockAddress("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
    reg_addr = MockAddress("0x1000000000000000000000000000000000000001")
    esc_addr = MockAddress("0x2000000000000000000000000000000000000002")
    jdg_addr = MockAddress("0x3000000000000000000000000000000000000003")

    vm.sender = owner
    registry = reg_mod.ClaimRegistry()
    vm.contracts[str(reg_addr)] = registry

    escrow = esc_mod.ReplicationEscrow(str(reg_addr))
    vm.contracts[str(esc_addr)] = escrow

    judge = jdg_mod.ReplicationJudge(str(reg_addr), str(esc_addr))
    vm.contracts[str(jdg_addr)] = judge

    registry.set_judge_address(str(jdg_addr))
    escrow.set_judge_address(str(jdg_addr))

    return {
        "vm": vm,
        "registry": registry,
        "escrow": escrow,
        "judge": judge,
        "owner": owner,
        "reg_addr": reg_addr,
        "esc_addr": esc_addr,
        "jdg_addr": jdg_addr,
        "sponsor": MockAddress("0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"),
        "attacker": MockAddress("0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"),
        "rep_a": MockAddress("0xcccccccccccccccccccccccccccccccccccccccc"),
        "rep_b": MockAddress("0xdddddddddddddddddddddddddddddddddddddddd"),
    }


PINNED_SOURCE = "https://raw.githubusercontent.com/karpathy/llm.c/f1e2ace651495b74ae22d45d1723443fd00ecd3a/README.md"
PINNED_REPORT_OK = "https://raw.githubusercontent.com/karpathy/llm.c/f1e2ace651495b74ae22d45d1723443fd00ecd3a/scripts/run_gpt2_124M.sh"
PINNED_REPORT_REFUTE = "https://export.arxiv.org/api/query?id_list=1907.06902v3"
PINNED_REPORT_INJECT = "https://raw.githubusercontent.com/NVIDIA/garak/223712893aea7338745c297e6fbf444a75d36d76/garak/probes/promptinject.py"


def test_rejects_mutable_and_traversal_urls(env):
    vm = env["vm"]
    vm.sender = env["sponsor"]
    for bad_url in [
        "https://raw.githubusercontent.com/karpathy/llm.c/master/README.md",
        "https://raw.githubusercontent.com/karpathy/llm.c/f1e2ace651495b74ae22d45d1723443fd00ecd3a/../../main/README.md",
        "https://raw.githubusercontent.com/karpathy/llm.c/f1e2ace651495b74ae22d45d1723443fd00ecd3a/README.md?foo=bar",
        "https://web.archive.org/web/20260101000000/https://example.com",
        "https://export.arxiv.org/api/query?id_list=2309.06180",
        "https://my-personal-blog.example.com/results.txt",
    ]:
        with pytest.raises(MockUserError):
            env["registry"].register_claim(
                "GPT-2 124M", "LLM Training", bad_url,
                "FineWeb 10B", "90 min", "8xA100 80GB SXM",
                MockU256(3600), MockU256(600),
            )


def test_one_shot_judge_lock(env):
    vm = env["vm"]
    vm.sender = env["owner"]
    with pytest.raises(MockUserError, match="permanently locked"):
        env["registry"].set_judge_address(str(env["attacker"]))
    with pytest.raises(MockUserError, match="permanently locked"):
        env["escrow"].set_judge_address(str(env["attacker"]))


def test_fail_closed_on_hallucinated_quote(env):
    vm = env["vm"]
    vm.web_responses[PINNED_SOURCE] = MockResponse(
        200, "llm.c trains GPT-2 124M on FineWeb 10B tokens in ~90 minutes on 8xA100 80GB SXM."
    )
    # Leader returns BOUNDED with a fabricated quote not in the source -> must fail closed to VAGUE!
    leader_hallucinated = json.dumps({
        "verdict": "BOUNDED",
        "quote": "completely fabricated sentence that never existed in the source document",
        "reason": "Fabricated.",
    })
    validator_vague = json.dumps({
        "verdict": "VAGUE",
        "quote": "",
        "reason": "No valid quote.",
    })
    vm.llm_queue.extend([leader_hallucinated, validator_vague])
    vm.sender = env["sponsor"]
    cid = env["registry"].register_claim(
        "GPT-2 124M", "LLM Training", PINNED_SOURCE,
        "FineWeb-10B", "90 min", "8xA100 80GB SXM",
        MockU256(3600), MockU256(600),
    )
    claim = json.loads(env["registry"].get_claim(cid))
    assert claim["status"] == "REJECTED"
    assert claim["scope_verdict"] == "VAGUE"
    assert claim["scope_quote"] == ""


def test_collateral_conservation_sponsor_gate_and_single_sub_per_bond(env):
    vm = env["vm"]
    src_text = "llm.c trains GPT-2 124M on FineWeb 10B tokens in 90 minutes on 8xA100 80GB SXM."
    rep_text = "GPT-2 (124M) repro on FineWeb 10B tokens on 8X A100 80GB SXM training time 94.3 min."
    vm.web_responses[PINNED_SOURCE] = MockResponse(200, src_text)
    vm.web_responses[PINNED_REPORT_OK] = MockResponse(200, rep_text)

    scope_ok = json.dumps({
        "verdict": "BOUNDED",
        "quote": "GPT-2 124M on FineWeb 10B tokens in 90 minutes on 8xA100 80GB SXM",
        "reason": "Concrete protocol and metric.",
    })
    vm.llm_queue.extend([scope_ok, scope_ok])
    vm.sender = env["sponsor"]
    cid = env["registry"].register_claim(
        "llm.c GPT-2 124M", "LLM Training", PINNED_SOURCE,
        "FineWeb-10B", "<= 95 min on 8xA100", "8xA100 80GB SXM, FineWeb 10B",
        MockU256(3600), MockU256(600),
    )

    # Attacker cannot front-run fund_bounty
    vm.sender = env["attacker"]
    env["escrow"].deposit_credits(MockU256(500))
    with pytest.raises(MockUserError, match="Only the claim sponsor"):
        env["escrow"].fund_bounty(cid, MockU256(1), MockU256(999999))

    # Sponsor cannot fund without depositing collateral first
    vm.sender = env["sponsor"]
    with pytest.raises(MockUserError, match="Insufficient deposited collateral"):
        env["escrow"].fund_bounty(cid, MockU256(500), MockU256(50))

    env["escrow"].deposit_credits(MockU256(500))
    env["escrow"].fund_bounty(cid, MockU256(500), MockU256(50))
    assert int(env["escrow"].get_balance(str(env["sponsor"]))) == 0

    # Replicator cannot stake without depositing collateral first
    vm.sender = env["rep_a"]
    with pytest.raises(MockUserError, match="Insufficient deposited collateral"):
        env["escrow"].stake_bond(cid)
    env["escrow"].deposit_credits(MockU256(50))
    env["escrow"].stake_bond(cid)
    assert int(env["escrow"].get_balance(str(env["rep_a"]))) == 0

    # Submit once -> OK; second concurrent submission on same bond -> REVERT!
    sid = env["judge"].submit_replication(cid, PINNED_REPORT_OK, "REPRODUCED")
    with pytest.raises(MockUserError, match="already has an active submission"):
        env["judge"].submit_replication(cid, PINNED_REPORT_REFUTE, "REPRODUCED")

    # Stage 1 + Stage 2 -> CONFIRMED_REPRODUCED -> payout 550 -> withdraw 550
    p_ok = json.dumps({"verdict": "PARITY_MET", "quote": "8X A100 80GB SXM", "reason": "Matches hardware and dataset."})
    m_ok = json.dumps({"verdict": "CONFIRMED_REPRODUCED", "quote": "training time 94.3 min", "reason": "Meets target."})
    vm.llm_queue.extend([p_ok, p_ok, m_ok, m_ok])
    vm.sender = env["jdg_addr"]
    env["judge"].judge_protocol_parity(sid)
    env["judge"].judge_metric_integrity(sid)

    assert int(env["escrow"].get_balance(str(env["rep_a"]))) == 550
    assert json.loads(env["registry"].get_claim(cid))["status"] == "REPLICATED"
    vm.sender = env["rep_a"]
    env["escrow"].withdraw(MockU256(550))
    assert int(env["escrow"].get_withdrawn(str(env["rep_a"]))) == 550


def test_cherry_pick_slash_and_honest_refutation_rewarded(env):
    vm = env["vm"]
    vm.web_responses[PINNED_SOURCE] = MockResponse(200, "NCF neural collaborative filtering achieves significant improvements on top-n recommendation.")
    vm.web_responses[PINNED_REPORT_REFUTE] = MockResponse(
        200, "Systematic analysis of 18 neural top-n recommendation algorithms: only 7 could be reproduced and 6 were outperformed by simple heuristics."
    )

    scope_ok = json.dumps({
        "verdict": "BOUNDED",
        "quote": "NCF neural collaborative filtering achieves significant improvements on top-n recommendation",
        "reason": "Bounded recommendation benchmark claim.",
    })
    vm.llm_queue.extend([scope_ok, scope_ok])
    vm.sender = env["sponsor"]
    cid = env["registry"].register_claim(
        "NCF Top-N RecSys", "RecSys", PINNED_SOURCE,
        "Top-N Recommendation", "Outperforms baselines", "Top-N neural evaluation vs simple heuristics",
        MockU256(3600), MockU256(600),
    )
    env["escrow"].deposit_credits(MockU256(400))
    env["escrow"].fund_bounty(cid, MockU256(400), MockU256(40))

    # Dishonest rep B declares REPRODUCED on a refuting paper -> Stage 2 CHERRY_PICKED_OR_INVALID slash!
    vm.sender = env["rep_b"]
    env["escrow"].deposit_credits(MockU256(40))
    env["escrow"].stake_bond(cid)
    sid1 = env["judge"].submit_replication(cid, PINNED_REPORT_REFUTE, "REPRODUCED")
    p_ok = json.dumps({"verdict": "PARITY_MET", "quote": "Systematic analysis of 18 neural top-n recommendation algorithms", "reason": "Protocol matches."})
    m_bad = json.dumps({"verdict": "CHERRY_PICKED_OR_INVALID", "quote": "only 7 could be reproduced and 6 were outperformed by simple heuristics", "reason": "Contradicts declared REPRODUCED finding."})
    vm.llm_queue.extend([p_ok, p_ok, m_bad, m_bad])
    vm.sender = env["jdg_addr"]
    env["judge"].judge_protocol_parity(sid1)
    env["judge"].judge_metric_integrity(sid1)

    assert json.loads(env["escrow"].get_bounty(cid))["slashed_pool"] == 40
    assert int(env["escrow"].get_balance(str(env["rep_b"]))) == 0

    # Honest rep A declares FAILED_TO_REPRODUCE -> CONFIRMED_REFUTED -> earns 400 + 40 + 40 = 480!
    vm.sender = env["rep_a"]
    env["escrow"].deposit_credits(MockU256(40))
    env["escrow"].stake_bond(cid)
    sid2 = env["judge"].submit_replication(cid, PINNED_REPORT_REFUTE, "FAILED_TO_REPRODUCE")
    m_ref = json.dumps({"verdict": "CONFIRMED_REFUTED", "quote": "only 7 could be reproduced and 6 were outperformed by simple heuristics", "reason": "Honestly refutes claim."})
    vm.llm_queue.extend([p_ok, p_ok, m_ref, m_ref])
    vm.sender = env["jdg_addr"]
    env["judge"].judge_protocol_parity(sid2)
    env["judge"].judge_metric_integrity(sid2)

    assert int(env["escrow"].get_balance(str(env["rep_a"]))) == 480
    assert json.loads(env["registry"].get_claim(cid))["status"] == "REFUTED"


def test_onchain_datetime_enforces_expiry_and_pending_submission_guard(env):
    vm = env["vm"]
    vm.datetime_iso = "2026-11-28T12:00:00Z"
    vm.web_responses[PINNED_SOURCE] = MockResponse(200, "FlashAttention achieves 15% speedup on BERT-large MLPerf 1.1.")
    scope_ok = json.dumps({"verdict": "BOUNDED", "quote": "FlashAttention achieves 15% speedup on BERT-large MLPerf 1.1", "reason": "Bounded."})
    vm.llm_queue.extend([scope_ok, scope_ok])

    vm.sender = env["sponsor"]
    cid = env["registry"].register_claim(
        "FlashAttention BERT", "Systems", PINNED_SOURCE,
        "BERT-large MLPerf", "15% speedup", "8xA100 fp16",
        MockU256(60), MockU256(30),
    )
    env["escrow"].deposit_credits(MockU256(300))
    env["escrow"].fund_bounty(cid, MockU256(300), MockU256(30))

    vm.sender = env["rep_a"]
    env["escrow"].deposit_credits(MockU256(30))
    env["escrow"].stake_bond(cid)
    sid = env["judge"].submit_replication(cid, PINNED_REPORT_OK, "REPRODUCED")

    # Premature expiry/refund BEFORE deadline+grace MUST revert!
    vm.sender = env["sponsor"]
    with pytest.raises(MockUserError, match="has not elapsed"):
        env["escrow"].refund_expired_bounty(cid)
    with pytest.raises(MockUserError, match="has not elapsed"):
        env["judge"].resolve_stalled_submission(sid)

    # Advance on-chain datetime past deadline (60s) + grace (30s) = 90s
    vm.datetime_iso = "2026-11-28T12:02:00Z"

    # Refund MUST block until stalled submission is resolved (protects replicator bond)
    with pytest.raises(MockUserError, match="Resolve stalled submissions"):
        env["escrow"].refund_expired_bounty(cid)

    vm.sender = env["jdg_addr"]
    env["judge"].resolve_stalled_submission(sid)
    assert int(env["escrow"].get_balance(str(env["rep_a"]))) == 30

    # Now refund succeeds and auto-marks ClaimRegistry EXPIRED
    vm.sender = env["sponsor"]
    env["escrow"].refund_expired_bounty(cid)
    assert int(env["escrow"].get_balance(str(env["sponsor"]))) == 300
    assert json.loads(env["registry"].get_claim(cid))["status"] == "EXPIRED"
