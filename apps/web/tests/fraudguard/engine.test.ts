import { describe, expect, it } from "vitest";

import {
  assessInvoice,
  invoiceDigest,
  quantityUnits,
} from "@/lib/fraudguard/engine";
import type {
  InvoiceLineSnapshot,
  InvoiceSnapshot,
} from "@/lib/fraudguard/types";

function line(
  overrides: Partial<InvoiceLineSnapshot> = {},
): InvoiceLineSnapshot {
  return {
    id: "demo-line-a",
    quantity: "2",
    unitAmountCents: 6500,
    totalCents: 13000,
    unit: "hour",
    lineType: "worker_service",
    supportItemCode: "demo-support-item",
    serviceDate: "2026-12-08T01:00:00.000Z",
    serviceRecordId: "demo-service-a",
    recipientId: "demo-worker-a",
    evidenceStatus: "submitted",
    evidenceIds: ["demo-evidence-a"],
    validationStatus: "ok",
    policyVersionId: "demo-policy-a",
    ...overrides,
  };
}

function invoice(overrides: Partial<InvoiceSnapshot> = {}): InvoiceSnapshot {
  return {
    invoiceId: "demo-invoice-a",
    tenantId: "demo-tenant-a",
    organisationId: "demo-org-a",
    participantId: "demo-participant-a",
    invoiceNumber: "DEMO-A",
    invoiceVersion: 1,
    currency: "AUD",
    status: "issued",
    subtotalCents: 13000,
    totalCents: 13000,
    platformFeeCents: 0,
    gstCents: 0,
    coPaymentCents: 0,
    creditCents: 0,
    discountCents: 0,
    disputed: false,
    amendments: [],
    lines: [line()],
    serviceRecords: [
      {
        id: "demo-service-a",
        quantity: "2",
        unit: "hour",
        supportItemCode: "demo-support-item",
        workerOrProviderId: "demo-worker-a",
        status: "invoiced",
        evidenceIds: ["demo-evidence-a"],
      },
    ],
    otherAllocations: [],
    allocationSearchComplete: true,
    financialActorIds: ["demo-author-a"],
    ...overrides,
  };
}

function repeatedInvoice(
  overrides: Partial<InvoiceSnapshot> = {},
): InvoiceSnapshot {
  return invoice({
    otherAllocations: [
      { ...line({ id: "demo-line-b" }), invoiceId: "demo-invoice-b" },
    ],
    ...overrides,
  });
}

function codes(snapshot: InvoiceSnapshot): string[] {
  return assessInvoice(snapshot).map((finding) => finding.ruleCode);
}

describe("FraudGuard financial checks", () => {
  it("does not raise a finding for a balanced evidenced service allocation", () => {
    expect(assessInvoice(invoice())).toEqual([]);
  });

  it("presents line differences as labelled AUD amounts without exposing integer storage units", () => {
    const finding = assessInvoice(
      invoice({
        lines: [
          line({ quantity: "1.0001", unitAmountCents: 6200, totalCents: 6200 }),
        ],
        subtotalCents: 6200,
        totalCents: 6200,
      }),
    ).find((item) => item.ruleCode === "line_arithmetic_mismatch");
    expect(finding?.observed).toBe("AUD $62.00");
    expect(finding?.expected).toBe("AUD $62.01 (1.0001 × AUD $62.00)");
  });

  it("formats subtotal and total differences, including negative expected credits, exactly", () => {
    const subtotal = assessInvoice(
      invoice({ subtotalCents: 6200, totalCents: 6200 }),
    ).find((item) => item.ruleCode === "subtotal_mismatch");
    expect(subtotal?.observed).toBe("AUD $62.00 recorded");
    expect(subtotal?.expected).toBe("AUD $130.00 from line items");
    const total = assessInvoice(invoice({ totalCents: 6200 })).find(
      (item) => item.ruleCode === "total_mismatch",
    );
    expect(total?.expected).toBe("AUD $130.00 from the recorded components");
    const credit = assessInvoice(
      invoice({ creditCents: 13001, totalCents: 0 }),
    ).find((item) => item.ruleCode === "total_mismatch");
    expect(credit?.observed).toBe("AUD $0.00 recorded");
    expect(credit?.expected).toBe("AUD -$0.01 from the recorded components");
  });

  it("does not lose cents when displaying a computed value beyond Number's safe integer range", () => {
    const finding = assessInvoice(
      invoice({
        lines: [
          line({
            quantity: "999999999999.9999",
            unitAmountCents: 2147483647,
            totalCents: 1,
          }),
        ],
      }),
    ).find((item) => item.ruleCode === "line_arithmetic_mismatch");
    expect(finding?.expected).toBe(
      "AUD $21,474,836,469,999,997,852.52 (999,999,999,999.9999 × AUD $21,474,836.47)",
    );
  });

  it.each(["JPY", "KWD", "USD", "aud", ""])(
    "requires a manual check for unsupported invoice currency %s",
    (currency) => {
      expect(() => assessInvoice(invoice({ currency }))).toThrow(
        "supports AUD invoices",
      );
    },
  );

  it("calculates decimal quantities exactly and rounds the final cent half up", () => {
    expect(quantityUnits("999999999999.9999")).toBe(9999999999999999n);
    const snapshot = invoice({
      lines: [
        line({ quantity: "1.5", unitAmountCents: 3333, totalCents: 5000 }),
      ],
      subtotalCents: 5000,
      totalCents: 5000,
    });
    expect(codes(snapshot)).not.toContain("line_arithmetic_mismatch");
    expect(
      codes({
        ...snapshot,
        lines: [
          line({ quantity: "1.5", unitAmountCents: 3333, totalCents: 4999 }),
        ],
        subtotalCents: 4999,
        totalCents: 4999,
      }),
    ).toContain("line_arithmetic_mismatch");
  });

  it.each(["1.00001", "1e2", "-1", "NaN", "1000000000000", ""])(
    "leaves unsupported quantity %s unresolved",
    (quantity) => {
      expect(quantityUnits(quantity)).toBeNull();
      expect(codes(invoice({ lines: [line({ quantity })] }))).toContain(
        "quantity_precision_unresolved",
      );
    },
  );

  it("reconciles fees, GST, co-payments, discounts and credits using the billing convention", () => {
    const snapshot = invoice({
      platformFeeCents: 500,
      gstCents: 50,
      coPaymentCents: 200,
      discountCents: 100,
      creditCents: 1000,
      totalCents: 12650,
    });
    expect(codes(snapshot)).not.toContain("total_mismatch");
    expect(codes({ ...snapshot, totalCents: 12651 })).toContain(
      "total_mismatch",
    );
  });

  it("treats missing evidence as incomplete information, without claiming a service did not occur", () => {
    const finding = assessInvoice(
      invoice({ lines: [line({ evidenceIds: [] })] }),
    ).find((item) => item.ruleCode === "service_evidence_needed");
    expect(finding?.uncertainty).toContain(
      "does not show that a service did not happen",
    );
    expect(finding?.nextStep).toContain("preferred communication method");
  });

  it.each([
    "cancellation_fee",
    "reimbursement",
    "refund",
    "adjustment",
    "platform_fee",
  ])("does not infer phantom care from %s", (lineType) => {
    expect(
      codes(invoice({ lines: [line({ lineType, evidenceIds: [] })] })),
    ).not.toContain("service_evidence_needed");
  });

  it("requests historical pricing context without applying a cap or labelling a breach", () => {
    const finding = assessInvoice(
      invoice({
        lines: [line({ validationStatus: "POLICY_REVIEW_REQUIRED" })],
      }),
    ).find((item) => item.ruleCode === "pricing_context_needed");
    expect(finding?.uncertainty).toContain("No price breach is inferred");
    expect(finding?.nextStep).toContain("Do not use today's cap automatically");
  });
});

describe("FraudGuard repeated-allocation boundaries", () => {
  it("detects a possible over-allocation across separate invoices for the same precise allocation", () => {
    const finding = assessInvoice(repeatedInvoice()).find(
      (item) => item.ruleCode === "possible_repeated_allocation",
    );
    expect(finding?.lineIds).toEqual(["demo-line-a"]);
    expect(finding?.evidenceIds).toEqual(["demo-evidence-a"]);
    expect(finding?.uncertainty).toContain("may still explain this");
    expect(finding?.observed).toBe("4 hours allocated across 2 invoices");
    expect(finding?.expected).toBe("2 hours in the referenced service record");
  });

  it("displays exact service quantities at the supported precision bound", () => {
    const snapshot = invoice({
      lines: [
        line({
          quantity: "999999999999.9999",
          unitAmountCents: 1,
          totalCents: 1,
        }),
      ],
      serviceRecords: [
        { ...invoice().serviceRecords[0]!, quantity: "999999999999.9999" },
      ],
      otherAllocations: [
        {
          ...line({
            id: "demo-line-b",
            quantity: "0.0001",
            unitAmountCents: 1,
            totalCents: 1,
          }),
          invoiceId: "demo-invoice-b",
        },
      ],
    });
    const finding = assessInvoice(snapshot).find(
      (item) => item.ruleCode === "possible_repeated_allocation",
    );
    expect(finding?.observed).toBe(
      "1,000,000,000,000 hours allocated across 2 invoices",
    );
    expect(finding?.expected).toBe(
      "999,999,999,999.9999 hours in the referenced service record",
    );
  });

  it("allows partial invoices whose combined quantity equals the recorded service", () => {
    expect(
      codes(
        invoice({
          lines: [line({ quantity: "1", totalCents: 6500 })],
          subtotalCents: 6500,
          totalCents: 6500,
          otherAllocations: [
            {
              ...line({ id: "demo-line-b", quantity: "1", totalCents: 6500 }),
              invoiceId: "demo-invoice-b",
            },
          ],
        }),
      ),
    ).not.toContain("possible_repeated_allocation");
  });

  it("does not turn two component buckets on one invoice into duplicate hours", () => {
    const snapshot = invoice({
      lines: [
        line({ quantity: "1", totalCents: 6500 }),
        line({ id: "demo-line-b", quantity: "1", totalCents: 6500 }),
      ],
      serviceRecords: [{ ...invoice().serviceRecords[0]!, quantity: "1" }],
    });
    expect(codes(snapshot)).not.toContain("possible_repeated_allocation");
    expect(codes(snapshot)).toContain("allocation_context_needed");
  });

  it("keeps travel and direct support component quantities separate", () => {
    const snapshot = invoice({
      lines: [
        line({ quantity: "1", totalCents: 6500 }),
        line({
          id: "demo-travel",
          lineType: "transport",
          quantity: "1",
          totalCents: 6500,
        }),
      ],
      serviceRecords: [{ ...invoice().serviceRecords[0]!, quantity: "1" }],
    });
    expect(codes(snapshot)).not.toContain("possible_repeated_allocation");
  });

  it("does not combine different workers' hours or infer which worker owns a missing recipient", () => {
    const differentWorker = repeatedInvoice({
      otherAllocations: [
        {
          ...line({ id: "demo-line-b", recipientId: "demo-worker-b" }),
          invoiceId: "demo-invoice-b",
        },
      ],
    });
    expect(codes(differentWorker)).not.toContain(
      "possible_repeated_allocation",
    );
    expect(codes(differentWorker)).toContain("allocation_context_needed");
    const unknownRecipient = repeatedInvoice({
      lines: [line({ recipientId: null })],
    });
    expect(codes(unknownRecipient)).not.toContain(
      "possible_repeated_allocation",
    );
    expect(codes(unknownRecipient)).toContain("allocation_context_needed");
  });

  it.each(["void", "cancelled", "credited", "refunded"])(
    "does not count a %s invoice against its replacement",
    (status) => {
      const result = codes(repeatedInvoice({ status }));
      expect(result).not.toContain("possible_repeated_allocation");
      expect(result).toContain("allocation_context_needed");
    },
  );

  it("does not ignore negative adjustment lines while summing positive allocations", () => {
    const snapshot = repeatedInvoice({
      lines: [
        line(),
        line({
          id: "demo-credit",
          totalCents: -6500,
          unitAmountCents: -6500,
          quantity: "1",
          lineType: "refund",
        }),
      ],
      subtotalCents: 6500,
      totalCents: 6500,
    });
    expect(codes(snapshot)).not.toContain("possible_repeated_allocation");
    expect(codes(snapshot)).toContain("allocation_context_needed");
  });

  it("requires reconciliation of credits on a related invoice", () => {
    const snapshot = repeatedInvoice({
      otherAllocations: [
        {
          ...line({ id: "demo-line-b" }),
          invoiceId: "demo-invoice-b",
          invoiceCreditCents: 6500,
        },
      ],
    });
    expect(codes(snapshot)).not.toContain("possible_repeated_allocation");
    expect(codes(snapshot)).toContain("allocation_context_needed");
  });

  it("does not silently clear missing service records or an incomplete allocation search", () => {
    const missing = codes(repeatedInvoice({ serviceRecords: [] }));
    expect(missing).toContain("allocation_context_needed");
    expect(missing).not.toContain("possible_repeated_allocation");
    const truncated = codes(
      repeatedInvoice({ allocationSearchComplete: false }),
    );
    expect(truncated).toContain("allocation_search_incomplete");
    expect(truncated).not.toContain("possible_repeated_allocation");
  });
});

describe("FraudGuard approval digest", () => {
  it("is stable across object key order", () => {
    const snapshot = invoice();
    const reordered = Object.fromEntries(
      Object.entries(snapshot).reverse(),
    ) as unknown as InvoiceSnapshot;
    expect(invoiceDigest(reordered)).toBe(invoiceDigest(snapshot));
  });

  it("changes when quantity changes even if the invoice ID, version and total do not", () => {
    const snapshot = invoice();
    expect(
      invoiceDigest({ ...snapshot, lines: [line({ quantity: "1.9999" })] }),
    ).not.toBe(invoiceDigest(snapshot));
  });

  it("binds evidence references, related allocations and amendment facts", () => {
    const snapshot = invoice();
    const original = invoiceDigest(snapshot);
    expect(
      invoiceDigest({
        ...snapshot,
        lines: [line({ evidenceIds: ["demo-new-evidence"] })],
      }),
    ).not.toBe(original);
    expect(invoiceDigest(repeatedInvoice())).not.toBe(original);
    const amended = {
      ...snapshot,
      amendments: [
        {
          id: "demo-credit-note",
          status: "issued",
          amountCents: 500,
          updatedAt: "2026-12-09T01:00:00Z",
        },
      ],
    };
    expect(invoiceDigest(amended)).not.toBe(original);
    expect(
      invoiceDigest({
        ...amended,
        amendments: [{ ...amended.amendments[0]!, amountCents: 1000 }],
      }),
    ).not.toBe(invoiceDigest(amended));
  });
});
