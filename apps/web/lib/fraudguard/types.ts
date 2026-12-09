/** Financial facts only; never a participant score or an assessment of honesty. */
export interface InvoiceLineSnapshot {
  id: string;
  quantity: string;
  unitAmountCents: number;
  totalCents: number;
  unit: string | null;
  lineType: string | null;
  supportItemCode: string | null;
  serviceDate: string | null;
  serviceRecordId: string | null;
  recipientId: string | null;
  evidenceStatus: string;
  evidenceIds: string[];
  validationStatus: string | null;
  policyVersionId: string | null;
}

export interface ServiceAllocationSnapshot {
  id: string;
  quantity: string;
  unit: string;
  supportItemCode: string | null;
  workerOrProviderId: string | null;
  status: string;
  evidenceIds: string[];
}

export interface InvoiceAmendmentSnapshot {
  id: string;
  status: string;
  amountCents: number;
  updatedAt: string;
}

export interface InvoiceSnapshot {
  invoiceId: string;
  tenantId: string;
  organisationId: string;
  participantId: string;
  invoiceNumber: string | null;
  invoiceVersion: number;
  currency: string;
  status: string;
  subtotalCents: number;
  totalCents: number;
  platformFeeCents: number;
  gstCents: number;
  coPaymentCents: number;
  creditCents: number;
  discountCents: number;
  disputed: boolean;
  /** Financial amendment facts only; never free-text reasons or care records. */
  amendments?: InvoiceAmendmentSnapshot[];
  lines: InvoiceLineSnapshot[];
  serviceRecords: ServiceAllocationSnapshot[];
  /** Other invoice allocations: same organisation, participant and service record. */
  otherAllocations: (InvoiceLineSnapshot & {
    invoiceId: string;
    invoiceStatus?: string;
    invoiceCreditCents?: number;
    invoiceAmendments?: InvoiceAmendmentSnapshot[];
    invoiceHasAdjustmentLines?: boolean;
  })[];
  allocationSearchComplete: boolean;
  /** Used only to prevent review of one's own financial work. */
  financialActorIds: string[];
}

export interface FraudGuardFinding {
  id: string;
  ruleCode: string;
  ruleVersion: string;
  title: string;
  explanation: string;
  observed: string;
  expected: string;
  uncertainty: string;
  nextStep: string;
  evidenceIds: string[];
  lineIds: string[];
}

export const REVIEW_DECISIONS = [
  "valid",
  "corrected",
  "needs_information",
  "escalate",
] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];
export const PARTICIPANT_RESPONSES = [
  "matches",
  "partly_matches",
  "not_received",
  "need_time",
  "unsure",
  "independent_help",
] as const;
export type ParticipantResponse = (typeof PARTICIPANT_RESPONSES)[number];
