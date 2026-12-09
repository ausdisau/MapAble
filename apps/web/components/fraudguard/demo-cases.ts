import type { FraudGuardCaseView } from "./types";

/** UI examples only: fictional records, never submitted to a live assessment API. */
export function createFraudGuardDemoCases(): FraudGuardCaseView[] {
  const snapshot = { assessedAt: "2026-12-01T01:00:00.000Z", isStale: false };
  const capabilities = { canReview: false, canRespond: true };
  return [
    {
      id: "demo-duplicate",
      title: "Two invoices may describe one visit",
      invoiceLabel: "DEMO-1001",
      amountCents: 12400,
      currency: "AUD",
      status: "open",
      version: 1,
      snapshot: { ...snapshot },
      participantMessage:
        "Two fictional invoices refer to the same visit. One may be a corrected invoice. A reviewer needs to check the records before drawing a conclusion.",
      findings: [
        {
          id: "demo-duplicate-finding",
          ruleCode: "DEMO_POSSIBLE_DUPLICATE",
          title: "Possible duplicate charge",
          explanation:
            "Matching dates and amounts can have an innocent explanation. This example needs a comparison of the original and replacement invoice.",
          observed:
            "DEMO-1001 and DEMO-1002 both describe one two-hour visit on 1 December.",
          expected:
            "Each charge should describe a distinct service or clearly replace an earlier invoice.",
          uncertainty:
            "The records do not say whether the second invoice is a replacement.",
          nextStep:
            "Ask for the invoice relationship and any credit or cancellation record.",
        },
      ],
      continuity: {
        level: "routine",
        message:
          "The planned support remains separate from this invoice check. This demonstration does not change a booking or payment.",
      },
      events: [],
      capabilities: { ...capabilities },
    },
    {
      id: "demo-communication",
      title: "More time to communicate",
      invoiceLabel: "DEMO-2001",
      amountCents: 6200,
      currency: "AUD",
      status: "awaiting_information",
      version: 1,
      snapshot: { ...snapshot },
      participantMessage:
        "The participant uses AAC and has asked for more time while their device is being repaired. A delayed response is a communication need, not evidence of wrongdoing.",
      findings: [],
      continuity: {
        level: "needs_attention",
        message:
          "Arrange the person's preferred communication method and a suitable response time. Do not treat silence as agreement or cancel support because a response is delayed.",
      },
      events: [
        {
          id: "demo-communication-request",
          at: "2026-12-01T00:30:00.000Z",
          label: "Communication support requested",
          detail:
            "The fictional participant requested text communication and additional time.",
        },
      ],
      capabilities: { ...capabilities },
    },
    {
      id: "demo-balance",
      title: "An account error may interrupt support",
      invoiceLabel: "DEMO-3001",
      amountCents: 18600,
      currency: "AUD",
      status: "open",
      version: 1,
      snapshot: { ...snapshot },
      participantMessage:
        "A fictional account shows the same payment deducted twice. The displayed balance may be wrong. This is a possible administration error, not evidence against the participant.",
      findings: [
        {
          id: "demo-balance-finding",
          ruleCode: "DEMO_BALANCE_DISCREPANCY",
          title: "Check the displayed balance",
          explanation:
            "A duplicate accounting entry could make funding appear exhausted even though the actual balance is different.",
          observed:
            "One payment reference appears against two deductions of $186.00.",
          expected:
            "The account should reconcile to the underlying payment and any reversal.",
          uncertainty:
            "The authoritative payment and reversal records have not been compared.",
          nextStep:
            "Reconcile the account and arrange a human continuity review before acting on the displayed balance.",
        },
      ],
      continuity: {
        level: "urgent",
        message:
          "A support visit is scheduled soon. A named person must check continuity arrangements. Marking this urgent does not itself arrange or guarantee interim support.",
      },
      events: [],
      capabilities: { ...capabilities },
    },
  ];
}
