# v0.4.0
# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }

import json
import genlayer as gl
from genlayer.types import *
from genlayer.storage import TreeMap, DynArray


class ReplicationEscrow(gl.contract.Contract):
    owner: Address
    registry_address: Address
    judge_address: Address
    balances: TreeMap[str, u256]
    withdrawn_total: TreeMap[str, u256]
    bounties: TreeMap[u256, str]
    bounty_claim_ids: DynArray[u256]
    bonds: TreeMap[str, u256]

    def __init__(self, registry_addr: str):
        self.owner = gl.message.sender_address
        self.registry_address = Address(registry_addr)
        self.judge_address = gl.message.sender_address

    def _bond_key(self, claim_id: u256, replicator: str) -> str:
        return f"{int(claim_id)}:{replicator.lower()}"

    def _credit(self, addr: str, amount: u256) -> None:
        key = addr.lower()
        cur = int(self.balances[key]) if key in self.balances else 0
        self.balances[key] = u256(cur + int(amount))

    @gl.public.write
    def set_judge_address(self, judge_addr: str) -> None:
        if gl.message.sender_address != self.owner:
            raise gl.vm.UserError("[EXPECTED] Only owner can set judge address")
        self.judge_address = Address(judge_addr)

    @gl.public.write
    def fund_bounty(
        self,
        claim_id: u256,
        bounty_amount: u256,
        required_bond: u256,
    ) -> str:
        if bounty_amount == u256(0) or required_bond == u256(0):
            raise gl.vm.UserError("[EXPECTED] bounty_amount and required_bond must be > 0")
        if claim_id in self.bounties:
            raise gl.vm.UserError("[EXPECTED] Bounty already funded for this claim")

        reg = gl.contract.get_at(self.registry_address)
        is_open = reg.view().is_claim_open(claim_id)
        if not is_open:
            raise gl.vm.UserError("[EXPECTED] Claim is not OPEN in ClaimRegistry")

        record = {
            "claim_id": int(claim_id),
            "sponsor": str(gl.message.sender_address),
            "bounty_amount": int(bounty_amount),
            "required_bond": int(required_bond),
            "slashed_pool": 0,
            "status": "FUNDED",
            "winner": "",
            "winning_submission_id": 0,
            "settlement_outcome": "",
        }
        self.bounties[claim_id] = json.dumps(record, sort_keys=True)
        self.bounty_claim_ids.append(claim_id)
        return self.bounties[claim_id]

    @gl.public.write
    def stake_bond(self, claim_id: u256) -> u256:
        if claim_id not in self.bounties:
            raise gl.vm.UserError("[EXPECTED] No funded bounty for this claim")
        bounty = json.loads(self.bounties[claim_id])
        if bounty["status"] != "FUNDED":
            raise gl.vm.UserError("[EXPECTED] Bounty is no longer active")

        replicator = str(gl.message.sender_address)
        key = self._bond_key(claim_id, replicator)
        existing = int(self.bonds[key]) if key in self.bonds else 0
        if existing > 0:
            raise gl.vm.UserError("[EXPECTED] Replicator already has an active bond for this claim")

        req = u256(int(bounty["required_bond"]))
        self.bonds[key] = req
        return req

    @gl.public.write
    def settle_submission(
        self,
        claim_id: u256,
        submission_id: u256,
        replicator: str,
        outcome: str,
    ) -> str:
        if gl.message.sender_address != self.judge_address:
            raise gl.vm.UserError("[EXPECTED] Only ReplicationJudge can settle submissions")
        if claim_id not in self.bounties:
            raise gl.vm.UserError("[EXPECTED] Bounty does not exist")

        bounty = json.loads(self.bounties[claim_id])
        key = self._bond_key(claim_id, replicator)
        staked = int(self.bonds[key]) if key in self.bonds else 0
        if staked > 0:
            self.bonds[key] = u256(0)

        if outcome in ("CONFIRMED_REPRODUCED", "CONFIRMED_REFUTED") and bounty["status"] == "FUNDED":
            payout = int(bounty["bounty_amount"]) + staked + int(bounty["slashed_pool"])
            self._credit(replicator, u256(payout))
            bounty["status"] = "PAID"
            bounty["winner"] = replicator
            bounty["winning_submission_id"] = int(submission_id)
            bounty["settlement_outcome"] = outcome
            bounty["slashed_pool"] = 0
        elif outcome in ("PARITY_VIOLATED", "CHERRY_PICKED_OR_INVALID"):
            # Slash replicator bond into the claim's audit/reward pool; keep bounty open
            bounty["slashed_pool"] = int(bounty["slashed_pool"]) + staked
        else:
            # INSUFFICIENT_EVIDENCE or late settlement after bounty already closed: refund bond
            if staked > 0:
                self._credit(replicator, u256(staked))

        self.bounties[claim_id] = json.dumps(bounty, sort_keys=True)
        return self.bounties[claim_id]

    @gl.public.write
    def refund_expired_bounty(self, claim_id: u256, current_epoch: u256) -> str:
        if claim_id not in self.bounties:
            raise gl.vm.UserError("[EXPECTED] Bounty does not exist")
        bounty = json.loads(self.bounties[claim_id])
        if bounty["status"] != "FUNDED":
            raise gl.vm.UserError("[EXPECTED] Bounty is not active")

        reg = gl.contract.get_at(self.registry_address)
        claim_raw = reg.view().get_claim(claim_id)
        if not claim_raw:
            raise gl.vm.UserError("[EXPECTED] Claim not found in ClaimRegistry")
        claim = json.loads(claim_raw)

        expiry = int(claim["deadline_epoch"]) + int(claim["grace_epochs"])
        if int(current_epoch) <= expiry:
            raise gl.vm.UserError("[EXPECTED] Claim deadline + grace period has not elapsed")

        refund = int(bounty["bounty_amount"]) + int(bounty["slashed_pool"])
        self._credit(bounty["sponsor"], u256(refund))
        bounty["status"] = "REFUNDED"
        bounty["slashed_pool"] = 0
        bounty["settlement_outcome"] = "EXPIRED_REFUND"
        self.bounties[claim_id] = json.dumps(bounty, sort_keys=True)
        return self.bounties[claim_id]

    @gl.public.write
    def withdraw(self, amount: u256) -> u256:
        if amount == u256(0):
            raise gl.vm.UserError("[EXPECTED] Withdraw amount must be > 0")
        key = str(gl.message.sender_address).lower()
        cur = int(self.balances[key]) if key in self.balances else 0
        if cur < int(amount):
            raise gl.vm.UserError("[EXPECTED] Insufficient withdrawable balance")
        self.balances[key] = u256(cur - int(amount))
        prev_w = int(self.withdrawn_total[key]) if key in self.withdrawn_total else 0
        self.withdrawn_total[key] = u256(prev_w + int(amount))
        return self.balances[key]

    @gl.public.view
    def get_bounty(self, claim_id: u256) -> str:
        if claim_id not in self.bounties:
            return ""
        return self.bounties[claim_id]

    @gl.public.view
    def get_all_bounties(self) -> str:
        items = []
        for i in range(len(self.bounty_claim_ids)):
            cid = self.bounty_claim_ids[i]
            items.append(json.loads(self.bounties[cid]))
        return json.dumps(items)

    @gl.public.view
    def has_active_bond(self, claim_id: u256, replicator: str) -> bool:
        key = self._bond_key(claim_id, replicator)
        if key not in self.bonds:
            return False
        return int(self.bonds[key]) > 0

    @gl.public.view
    def get_bond(self, claim_id: u256, replicator: str) -> u256:
        key = self._bond_key(claim_id, replicator)
        if key not in self.bonds:
            return u256(0)
        return self.bonds[key]

    @gl.public.view
    def get_balance(self, addr: str) -> u256:
        key = addr.lower()
        if key not in self.balances:
            return u256(0)
        return self.balances[key]

    @gl.public.view
    def get_withdrawn(self, addr: str) -> u256:
        key = addr.lower()
        if key not in self.withdrawn_total:
            return u256(0)
        return self.withdrawn_total[key]
