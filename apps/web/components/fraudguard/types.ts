/** Browser-safe projections only. Authority and tenancy are resolved on the server. */
export type FraudGuardCaseStatus =
  | "open"
  | "awaiting_information"
  | "reviewed"
  | "escalated";

export type FraudGuardParticipantResponse =
  | "matches"
  | "partly_matches"
  | "not_received"
  | "need_time"
  | "unsure"
  | "independent_help";

export type FraudGuardReviewDecision =
  | "valid"
  | "corrected"
  | "needs_information"
  | "escalate";

export interface FraudGuardFindingView {
  id: string;
  ruleCode: string;
  title: string;
  explanation: string;
  observed: string;
  expected: string;
  uncertainty: string;
  nextStep: string;
}

export interface FraudGuardCaseView {
  id: string;
  title: string;
  invoiceLabel: string;
  amountCents: number;
  currency: string;
  status: FraudGuardCaseStatus;
  version: number;
  snapshot: {
    assessedAt: string;
    isStale: boolean;
  };
  participantMessage: string;
  findings: FraudGuardFindingView[];
  continuity: {
    level: "routine" | "needs_attention" | "urgent";
    message: string;
  };
  events: Array<{
    id: string;
    at: string;
    label: string;
    detail: string;
  }>;
  capabilities: {
    canReview: boolean;
    canRespond: boolean;
  };
}

export interface FraudGuardParticipantInput {
  response: FraudGuardParticipantResponse;
  note: string;
  expectedVersion: number;
}

export interface FraudGuardReviewInput {
  decision: FraudGuardReviewDecision;
  reason: string;
  expectedVersion: number;
  conflictOfInterest: false;
}
