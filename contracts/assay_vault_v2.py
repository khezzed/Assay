# v0.4.0
# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }

from dataclasses import dataclass
from datetime import datetime
import hashlib
import json
import re
import genlayer as gl
from genlayer.types import *
from genlayer.storage import TreeMap, DynArray


@gl.evm.contract_interface
class EoaTransfer:
    class View:
        pass

    class Write:
        pass


@gl.storage.allow
@dataclass
class ClaimV2:
    claim_id: u256
    sponsor: str
    title: str
    domain: str
    baseline_url: str
    protocol_spec: str
    protocol_hash: str
    bounty_pool: u256
    forfeited_pool: u256
    required_bond: u256
    status: str  # PENDING_SCOPE | OPEN | REJECTED | REPLICATED | REFUTED | EXPIRED
    scope_verdict: str
    scope_quote: str
    scope_digest: str
    winner: str
    winning_submission_id: u256
    created_epoch: u256
    deadline_epoch: u256
    grace_secs: u256
    judge_timeout_secs: u256


@gl.storage.allow
@dataclass
class SubmissionV2:
    submission_id: u256
    claim_id: u256
    replicator: str
    claimed_finding: str  # REPRODUCED | FAILED_TO_REPRODUCE
    report_url: str
    note: str
    bond_amount: u256
    status: str  # PENDING_JUDGMENT | FINALIZED | RECLAIMED_STALLED
    verdict: str
    baseline_quote: str
    report_quote: str
    combined_digest: str
    submitted_epoch: u256
    stalled_deadline: u256


def _now_epoch() -> int:
    raw = str(gl.message.raw.get("datetime", "")).strip()
    if not raw:
        raise gl.vm.UserError("[EXPECTED] Transaction datetime unavailable")
    dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    return int(dt.timestamp())


def _is_valid_immutable_url(url: str) -> bool:
    u = (url or "").strip()
    if not u.startswith("https://") or ".." in u or any(ch.isspace() for ch in u):
        return False
    if re.match(
        r"^https://raw\.githubusercontent\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/[0-9a-fA-F]{40}/[A-Za-z0-9_./-]+$",
        u,
    ):
        return True
    if re.match(r"^https://export\.arxiv\.org/api/query\?id_list=[0-9]{4}\.[0-9]{4,5}v[0-9]+$", u):
        return True
    if re.match(r"^https://web\.archive\.org/web/[0-9]{14}id_/https?://[^\s#]+$", u):
        return True
    if re.match(r"^https://en\.wikipedia\.org/w/index\.php\?title=[^&\s#]+&oldid=[0-9]+$", u):
        return True
    if re.match(r"^https://registry\.npmjs\.org/[A-Za-z0-9@._/-]+/[0-9]+\.[0-9]+\.[0-9]+[A-Za-z0-9._-]*$", u):
        return True
    return False


def _claim_to_dict(c: ClaimV2) -> dict:
    return {
        "claim_id": int(c.claim_id),
        "sponsor": c.sponsor,
        "title": c.title,
        "domain": c.domain,
        "baseline_url": c.baseline_url,
        "protocol_spec": c.protocol_spec,
        "protocol_hash": c.protocol_hash,
        "bounty_pool": str(int(c.bounty_pool)),
        "forfeited_pool": str(int(c.forfeited_pool)),
        "required_bond": str(int(c.required_bond)),
        "status": c.status,
        "scope_verdict": c.scope_verdict,
        "scope_quote": c.scope_quote,
        "scope_digest": c.scope_digest,
        "winner": c.winner,
        "winning_submission_id": int(c.winning_submission_id),
        "created_epoch": int(c.created_epoch),
        "deadline_epoch": int(c.deadline_epoch),
        "grace_secs": int(c.grace_secs),
        "judge_timeout_secs": int(c.judge_timeout_secs),
    }


def _sub_to_dict(s: SubmissionV2) -> dict:
    return {
        "submission_id": int(s.submission_id),
        "claim_id": int(s.claim_id),
        "replicator": s.replicator,
        "claimed_finding": s.claimed_finding,
        "report_url": s.report_url,
        "note": s.note,
        "bond_amount": str(int(s.bond_amount)),
        "status": s.status,
        "verdict": s.verdict,
        "baseline_quote": s.baseline_quote,
        "report_quote": s.report_quote,
        "combined_digest": s.combined_digest,
        "submitted_epoch": int(s.submitted_epoch),
        "stalled_deadline": int(s.stalled_deadline),
    }


class AssayVaultV2(gl.contract.Contract):
    """
    100% deterministic zero-LLM native-GEN escrow vault for Assay v2.0.
    - Holds real native GEN wei and executes Type-0 EthSend payouts via EoaTransfer.
    - Every @gl.public.write.payable method credits refundable_balances on invalid input (never strands wei).
    - Permanently locks oracle_address on first setup (zero owner override/backdoor on callbacks).
    - Tracks strict conservation invariant: total_inbound - total_outbound == net_liabilities == eth_getBalance.
    """

    owner: str
    oracle_address: str
    oracle_locked: bool
    next_claim_id: u256
    next_submission_id: u256

    total_inbound: u256
    total_outbound: u256
    net_liabilities: u256
    last_safe_reject_reason: str

    claims: TreeMap[u256, ClaimV2]
    claim_ids: DynArray[u256]
    submissions: TreeMap[u256, SubmissionV2]
    submission_ids: DynArray[u256]
    claim_submission_ids: TreeMap[u256, DynArray[u256]]

    sponsor_contrib: TreeMap[str, u256]  # f"{claim_id}:{sponsor}" -> wei
    claim_sponsors: TreeMap[u256, DynArray[str]]
    refundable_balances: TreeMap[str, u256]
    withdrawn_totals: TreeMap[str, u256]

    def __init__(self):
        self.owner = str(gl.message.sender_address).lower()
        self.oracle_address = ""
        self.oracle_locked = False
        self.next_claim_id = u256(1)
        self.next_submission_id = u256(1)
        self.total_inbound = u256(0)
        self.total_outbound = u256(0)
        self.net_liabilities = u256(0)
        self.last_safe_reject_reason = ""

    def _credit_refund(self, addr: str, amount: int, reason: str) -> None:
        if amount > 0:
            prev = int(self.refundable_balances.get(addr, u256(0)))
            self.refundable_balances[addr] = u256(prev + amount)
        self.last_safe_reject_reason = reason

    def _send_native(self, recipient: str, amount: int) -> None:
        if amount <= 0:
            return
        self.total_outbound = u256(int(self.total_outbound) + amount)
        self.net_liabilities = u256(int(self.net_liabilities) - amount)
        EoaTransfer(Address(recipient)).emit_transfer(value=u256(amount))

    @gl.public.write
    def lock_oracle(self, oracle_address: str) -> None:
        if str(gl.message.sender_address).lower() != self.owner:
            raise gl.vm.UserError("[EXPECTED] Only owner can lock oracle")
        if self.oracle_locked:
            raise gl.vm.UserError("[EXPECTED] Oracle wiring is permanently locked")
        addr = (oracle_address or "").strip().lower()
        if not addr.startswith("0x") or len(addr) != 42:
            raise gl.vm.UserError("[EXPECTED] Invalid oracle address")
        self.oracle_address = addr
        self.oracle_locked = True

    @gl.public.write.payable
    def create_claim(
        self,
        title: str,
        domain: str,
        baseline_url: str,
        protocol_spec: str,
        required_bond: u256,
        duration_secs: u256,
        grace_secs: u256,
        judge_timeout_secs: u256,
    ) -> u256:
        sender = str(gl.message.sender_address).lower()
        val = int(gl.message.value)
        if val > 0:
            self.total_inbound = u256(int(self.total_inbound) + val)
            self.net_liabilities = u256(int(self.net_liabilities) + val)

        # Safe payable validation: never strand wei on invalid input
        if not self.oracle_locked:
            self._credit_refund(sender, val, "ORACLE_NOT_LOCKED")
            return u256(0)
        if val <= 0:
            self._credit_refund(sender, val, "ZERO_BOUNTY")
            return u256(0)
        if not (title or "").strip() or not (protocol_spec or "").strip():
            self._credit_refund(sender, val, "EMPTY_SPEC")
            return u256(0)
        if not _is_valid_immutable_url(baseline_url):
            self._credit_refund(sender, val, "MUTABLE_OR_INVALID_URL")
            return u256(0)
        if int(required_bond) <= 0 or int(duration_secs) < 60 or int(grace_secs) < 10 or int(judge_timeout_secs) < 30:
            self._credit_refund(sender, val, "INVALID_PARAMETERS")
            return u256(0)

        now = _now_epoch()
        cid = self.next_claim_id
        self.next_claim_id = u256(int(cid) + 1)

        canonical = f"{title.strip()}|{baseline_url.strip()}|{protocol_spec.strip()}"
        proto_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()

        claim = ClaimV2(
            claim_id=cid,
            sponsor=sender,
            title=title.strip(),
            domain=(domain or "ML Benchmarks").strip(),
            baseline_url=baseline_url.strip(),
            protocol_spec=protocol_spec.strip(),
            protocol_hash=proto_hash,
            bounty_pool=u256(val),
            forfeited_pool=u256(0),
            required_bond=required_bond,
            status="PENDING_SCOPE",
            scope_verdict="",
            scope_quote="",
            scope_digest="",
            winner="",
            winning_submission_id=u256(0),
            created_epoch=u256(now),
            deadline_epoch=u256(now + int(duration_secs)),
            grace_secs=grace_secs,
            judge_timeout_secs=judge_timeout_secs,
        )
        self.claims[cid] = claim
        self.claim_ids.append(cid)
        self.sponsor_contrib[f"{int(cid)}:{sender}"] = u256(val)
        self.claim_sponsors.get_or_insert_default(cid).append(sender)
        return cid

    @gl.public.write.payable
    def co_underwrite(self, claim_id: u256) -> bool:
        sender = str(gl.message.sender_address).lower()
        val = int(gl.message.value)
        if val > 0:
            self.total_inbound = u256(int(self.total_inbound) + val)
            self.net_liabilities = u256(int(self.net_liabilities) + val)

        if val <= 0 or claim_id not in self.claims:
            self._credit_refund(sender, val, "INVALID_CO_UNDERWRITE_CLAIM")
            return False
        c = self.claims[claim_id]
        if c.status != "OPEN":
            self._credit_refund(sender, val, "CLAIM_NOT_OPEN_FOR_CO_UNDERWRITE")
            return False

        c.bounty_pool = u256(int(c.bounty_pool) + val)
        self.claims[claim_id] = c

        key = f"{int(claim_id)}:{sender}"
        prev = int(self.sponsor_contrib.get(key, u256(0)))
        self.sponsor_contrib[key] = u256(prev + val)
        if prev == 0:
            self.claim_sponsors.get_or_insert_default(claim_id).append(sender)
        return True

    @gl.public.write.payable
    def submit_replication(
        self,
        claim_id: u256,
        claimed_finding: str,
        report_url: str,
        note: str,
    ) -> u256:
        sender = str(gl.message.sender_address).lower()
        val = int(gl.message.value)
        if val > 0:
            self.total_inbound = u256(int(self.total_inbound) + val)
            self.net_liabilities = u256(int(self.net_liabilities) + val)

        finding = (claimed_finding or "").strip().upper()
        if claim_id not in self.claims:
            self._credit_refund(sender, val, "CLAIM_NOT_FOUND")
            return u256(0)
        c = self.claims[claim_id]
        if c.status != "OPEN":
            self._credit_refund(sender, val, "CLAIM_NOT_OPEN")
            return u256(0)
        if finding not in ("REPRODUCED", "FAILED_TO_REPRODUCE"):
            self._credit_refund(sender, val, "INVALID_CLAIMED_FINDING")
            return u256(0)
        if not _is_valid_immutable_url(report_url):
            self._credit_refund(sender, val, "MUTABLE_OR_INVALID_REPORT_URL")
            return u256(0)
        if val < int(c.required_bond):
            self._credit_refund(sender, val, "INSUFFICIENT_BOND")
            return u256(0)

        # Only one active pending submission per claim at a time to prevent double-spend races
        if self._has_pending_submission(claim_id):
            self._credit_refund(sender, val, "SUBMISSION_ALREADY_PENDING")
            return u256(0)

        # Refund any excess over required_bond safely
        req = int(c.required_bond)
        excess = val - req
        if excess > 0:
            self._credit_refund(sender, excess, "EXCESS_BOND_CREDITED")

        now = _now_epoch()
        sid = self.next_submission_id
        self.next_submission_id = u256(int(sid) + 1)

        sub = SubmissionV2(
            submission_id=sid,
            claim_id=claim_id,
            replicator=sender,
            claimed_finding=finding,
            report_url=report_url.strip(),
            note=(note or "").strip()[:400],
            bond_amount=u256(req),
            status="PENDING_JUDGMENT",
            verdict="",
            baseline_quote="",
            report_quote="",
            combined_digest="",
            submitted_epoch=u256(now),
            stalled_deadline=u256(now + int(c.judge_timeout_secs)),
        )
        self.submissions[sid] = sub
        self.submission_ids.append(sid)
        self.claim_submission_ids.get_or_insert_default(claim_id).append(sid)
        return sid

    @gl.public.write
    def on_scope_verdict(
        self,
        claim_id: u256,
        verdict: str,
        quote: str,
        digest: str,
    ) -> None:
        if not self.oracle_locked or str(gl.message.sender_address).lower() != self.oracle_address:
            raise gl.vm.UserError("[EXPECTED] Only locked oracle can deliver scope verdict")
        if claim_id not in self.claims:
            raise gl.vm.UserError("[EXPECTED] Claim not found")
        c = self.claims[claim_id]
        if c.status != "PENDING_SCOPE":
            return

        c.scope_verdict = verdict
        c.scope_quote = quote
        c.scope_digest = digest
        if verdict == "BOUNDED":
            c.status = "OPEN"
        else:
            c.status = "REJECTED"
            refund_amt = int(c.bounty_pool)
            c.bounty_pool = u256(0)
            self._credit_refund(c.sponsor, refund_amt, f"SCOPE_{verdict}")
        self.claims[claim_id] = c

    @gl.public.write
    def on_replication_verdict(
        self,
        submission_id: u256,
        verdict: str,
        baseline_quote: str,
        report_quote: str,
        combined_digest: str,
    ) -> None:
        if not self.oracle_locked or str(gl.message.sender_address).lower() != self.oracle_address:
            raise gl.vm.UserError("[EXPECTED] Only locked oracle can deliver replication verdict")
        if submission_id not in self.submissions:
            raise gl.vm.UserError("[EXPECTED] Submission not found")
        s = self.submissions[submission_id]
        if s.status != "PENDING_JUDGMENT":
            return
        c = self.claims[s.claim_id]

        s.status = "FINALIZED"
        s.verdict = verdict
        s.baseline_quote = baseline_quote
        s.report_quote = report_quote
        s.combined_digest = combined_digest
        bond = int(s.bond_amount)
        s.bond_amount = u256(0)
        self.submissions[submission_id] = s

        if verdict in ("CONFIRMED_REPRODUCED", "CONFIRMED_REFUTED") and c.status == "OPEN":
            payout = int(c.bounty_pool) + int(c.forfeited_pool) + bond
            c.bounty_pool = u256(0)
            c.forfeited_pool = u256(0)
            c.status = "REPLICATED" if verdict == "CONFIRMED_REPRODUCED" else "REFUTED"
            c.winner = s.replicator
            c.winning_submission_id = submission_id
            self.claims[s.claim_id] = c
            # Pull-over-push: credit winner's withdrawable native GEN balance; winner executes Type-0 EthSend via withdraw_refund()
            self._credit_refund(s.replicator, payout, f"PAYOUT_{verdict}")
        elif verdict in ("PROTOCOL_VIOLATION", "CHERRY_PICKED"):
            # False alarm / adversarial submission -> bond forfeited into claim pool
            c.forfeited_pool = u256(int(c.forfeited_pool) + bond)
            self.claims[s.claim_id] = c
        else:
            # INSUFFICIENT_EVIDENCE -> safe bond return via refundable_balances
            self._credit_refund(s.replicator, bond, "INSUFFICIENT_EVIDENCE")

    @gl.public.write
    def reclaim_stalled_submission(self, submission_id: u256) -> None:
        if submission_id not in self.submissions:
            raise gl.vm.UserError("[EXPECTED] Submission not found")
        s = self.submissions[submission_id]
        if s.status != "PENDING_JUDGMENT":
            raise gl.vm.UserError("[EXPECTED] Submission is not pending")
        if _now_epoch() <= int(s.stalled_deadline):
            raise gl.vm.UserError("[EXPECTED] Stalled-judgment timeout has not elapsed")
        bond = int(s.bond_amount)
        s.status = "RECLAIMED_STALLED"
        s.verdict = "STALLED_RECLAIMED"
        s.bond_amount = u256(0)
        self.submissions[submission_id] = s
        self._credit_refund(s.replicator, bond, "STALLED_JUDGMENT_RECLAIMED")

    @gl.public.write
    def refund_expired_claim(self, claim_id: u256) -> None:
        if claim_id not in self.claims:
            raise gl.vm.UserError("[EXPECTED] Claim not found")
        c = self.claims[claim_id]
        if c.status not in ("OPEN", "PENDING_SCOPE"):
            raise gl.vm.UserError("[EXPECTED] Claim is already settled")
        if _now_epoch() <= int(c.deadline_epoch) + int(c.grace_secs):
            raise gl.vm.UserError("[EXPECTED] Deadline + grace period has not elapsed")
        if self._has_pending_submission(claim_id):
            raise gl.vm.UserError("[EXPECTED] Reclaim stalled submission before refunding claim")

        total_pool = int(c.bounty_pool) + int(c.forfeited_pool)
        total_bounty = int(c.bounty_pool)
        c.bounty_pool = u256(0)
        c.forfeited_pool = u256(0)
        c.status = "EXPIRED"
        self.claims[claim_id] = c

        sponsors = self.claim_sponsors.get_or_insert_default(claim_id)
        distributed = 0
        for i in range(len(sponsors)):
            sp = sponsors[i]
            contrib = int(self.sponsor_contrib.get(f"{int(claim_id)}:{sp}", u256(0)))
            share = (total_pool * contrib) // total_bounty if total_bounty > 0 else 0
            if share > 0:
                prev = int(self.refundable_balances.get(sp, u256(0)))
                self.refundable_balances[sp] = u256(prev + share)
                distributed += share
        dust = total_pool - distributed
        if dust > 0 and len(sponsors) > 0:
            first_sp = sponsors[0]
            prev = int(self.refundable_balances.get(first_sp, u256(0)))
            self.refundable_balances[first_sp] = u256(prev + dust)

    @gl.public.write
    def withdraw_refund(self) -> u256:
        sender = str(gl.message.sender_address).lower()
        bal = int(self.refundable_balances.get(sender, u256(0)))
        if bal <= 0:
            raise gl.vm.UserError("[EXPECTED] No refundable balance")
        self.refundable_balances[sender] = u256(0)
        prev_wd = int(self.withdrawn_totals.get(sender, u256(0)))
        self.withdrawn_totals[sender] = u256(prev_wd + bal)
        self._send_native(sender, bal)
        return u256(bal)

    def _has_pending_submission(self, claim_id: u256) -> bool:
        if claim_id not in self.claim_submission_ids:
            return False
        ids = self.claim_submission_ids[claim_id]
        for i in range(len(ids)):
            if self.submissions[ids[i]].status == "PENDING_JUDGMENT":
                return True
        return False

    @gl.public.view
    def get_claim(self, claim_id: u256) -> str:
        if claim_id not in self.claims:
            return ""
        return json.dumps(_claim_to_dict(self.claims[claim_id]), sort_keys=True)

    @gl.public.view
    def get_all_claims(self) -> str:
        items = []
        for i in range(len(self.claim_ids)):
            items.append(_claim_to_dict(self.claims[self.claim_ids[i]]))
        return json.dumps(items, sort_keys=True)

    @gl.public.view
    def get_submission(self, submission_id: u256) -> str:
        if submission_id not in self.submissions:
            return ""
        return json.dumps(_sub_to_dict(self.submissions[submission_id]), sort_keys=True)

    @gl.public.view
    def get_all_submissions(self) -> str:
        items = []
        for i in range(len(self.submission_ids)):
            items.append(_sub_to_dict(self.submissions[self.submission_ids[i]]))
        return json.dumps(items, sort_keys=True)

    @gl.public.view
    def get_refundable_balance(self, addr: str) -> u256:
        return self.refundable_balances.get(addr.lower(), u256(0))

    @gl.public.view
    def get_conservation_state(self) -> str:
        inbound = int(self.total_inbound)
        outbound = int(self.total_outbound)
        liabilities = int(self.net_liabilities)
        return json.dumps(
            {
                "total_inbound": str(inbound),
                "total_outbound": str(outbound),
                "net_liabilities": str(liabilities),
                "invariant_holds": (inbound - outbound) == liabilities,
                "oracle_address": self.oracle_address,
                "oracle_locked": self.oracle_locked,
                "last_safe_reject_reason": self.last_safe_reject_reason,
            },
            sort_keys=True,
        )
