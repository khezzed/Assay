export interface ClaimRecord {
  claim_id: number;
  sponsor: string;
  title: string;
  domain: string;
  source_url: string;
  benchmark_name: string;
  target_metric: string;
  protocol_spec: string;
  protocol_hash: string;
  created_ts: number;
  deadline_ts: number;
  grace_secs: number;
  status: "OPEN" | "REJECTED" | "REPLICATED" | "REFUTED" | "EXPIRED" | string;
  scope_verdict: string;
  scope_quote: string;
  scope_slice_sha256: string;
  scope_reason: string;
  final_verdict: string;
  winning_submission_id: number;
  winning_replicator: string;
}

export interface BountyRecord {
  claim_id: number;
  sponsor: string;
  bounty_amount: number;
  required_bond: number;
  slashed_pool: number;
  status: "FUNDED" | "PAID" | "REFUNDED" | string;
  winner: string;
  winning_submission_id: number;
  settlement_outcome: string;
}

export interface SubmissionRecord {
  submission_id: number;
  claim_id: number;
  replicator: string;
  report_url: string;
  claimed_finding: "REPRODUCED" | "FAILED_TO_REPRODUCE" | string;
  submitted_ts: number;
  stage: "SUBMITTED" | "PARITY_JUDGED" | "FINALIZED" | "FALLBACK_INSUFFICIENT" | string;
  parity_verdict: string;
  parity_quote: string;
  parity_slice_sha256: string;
  parity_reason: string;
  metric_verdict: string;
  metric_quote: string;
  metric_slice_sha256: string;
  metric_reason: string;
  final_outcome: string;
}

export type TxLifecycle =
  | "idle"
  | "submitted"
  | "pending"
  | "accepted"
  | "finalized-success"
  | "finalized-error";

export interface TxTracker {
  label: string;
  hash?: string;
  stage: TxLifecycle;
  message?: string;
  updatedAt?: number;
}
