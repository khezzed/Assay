export interface ClaimV2 {
  claim_id: number;
  sponsor: string;
  title: string;
  domain: string;
  baseline_url: string;
  protocol_spec: string;
  protocol_hash: string;
  bounty_pool: string;
  forfeited_pool: string;
  required_bond: string;
  status: "PENDING_SCOPE" | "OPEN" | "REJECTED" | "REPLICATED" | "REFUTED" | "EXPIRED";
  scope_verdict: string;
  scope_quote: string;
  scope_digest: string;
  winner: string;
  winning_submission_id: number;
  created_epoch: number;
  deadline_epoch: number;
  grace_secs: number;
  judge_timeout_secs: number;
}

export interface SubmissionV2 {
  submission_id: number;
  claim_id: number;
  replicator: string;
  claimed_finding: "REPRODUCED" | "FAILED_TO_REPRODUCE";
  report_url: string;
  note: string;
  bond_amount: string;
  status: "PENDING_JUDGMENT" | "FINALIZED" | "RECLAIMED_STALLED";
  verdict: string;
  baseline_quote: string;
  report_quote: string;
  combined_digest: string;
  submitted_epoch: number;
  stalled_deadline: number;
}

export interface ConservationState {
  total_inbound: string;
  total_outbound: string;
  net_liabilities: string;
  invariant_holds: boolean;
  oracle_address: string;
  oracle_locked: boolean;
  last_safe_reject_reason: string;
  liveEthGetBalanceWei?: string;
}

export interface ProofTxRecord {
  label: string;
  contract: string;
  method: string;
  txHash: string;
  explorerUrl: string;
  executionSuccess: boolean;
  childTxHashes?: string[];
  recordedAt: string;
}

export interface EnrichedClaimV2 {
  claim: ClaimV2;
  submissions: SubmissionV2[];
}

export type TxLifecycle = "submitted" | "pending" | "accepted" | "finalized-success" | "finalized-error";
