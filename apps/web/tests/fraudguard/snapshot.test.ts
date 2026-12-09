import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import { loadInvoiceSnapshot } from "@/lib/fraudguard/snapshot";

const scope = { tenantId: "demo-tenant-a", organisationId: "demo-org-a" };

function database(currency = "AUD") {
  const selectedLine = {
    id: "demo-line-a",
    quantity: new Prisma.Decimal("2"),
    unitAmountCents: 6500,
    totalCents: 13000,
    unit: "hour",
    lineType: "worker_service",
    ndisLineItem: "demo-support-item",
    serviceDate: new Date("2026-12-08T01:00:00Z"),
    serviceRecordId: "demo-service-a",
    recipientId: "demo-worker-a",
    evidenceStatus: "submitted",
    validationStatus: "ok",
    policyVersionId: "demo-policy-a",
    evidence: [{ id: "demo-line-evidence" }],
  };
  const invoice = {
    id: "demo-invoice-a",
    userId: "demo-participant-a",
    invoiceNumber: "DEMO-A",
    draftVersion: 1,
    currency,
    status: "issued",
    subtotalCents: 13000,
    totalCents: 13000,
    platformFeeCents: 0,
    gstCents: 0,
    coPaymentCents: 0,
    creditCents: 0,
    discountCents: 0,
    disputedAt: null,
    lineItems: [selectedLine],
    transitions: [],
    approvals: [],
    creditNotes: [
      {
        id: "demo-note-a",
        status: "draft",
        amountCents: 500,
        createdById: "demo-credit-author",
        updatedAt: new Date("2026-12-09T01:00:00Z"),
        reason: "SENSITIVE_PRIVATE_REASON",
      },
    ],
    notesForBilling: "SENSITIVE_CARE_NOTE",
  };
  const records = [
    {
      id: "demo-service-a",
      quantity: new Prisma.Decimal("2"),
      unit: "hour",
      supportItemCode: "demo-support-item",
      workerOrProviderId: "demo-worker-a",
      status: "invoiced",
      lockedByUserId: "demo-lock-author",
      evidence: [{ id: "demo-service-evidence" }],
      notesForBilling: "SENSITIVE_SERVICE_NOTE",
    },
  ];
  const mocks = {
    billingInvoice: { findFirst: vi.fn().mockResolvedValue(invoice) },
    billingServiceRecord: { findMany: vi.fn().mockResolvedValue(records) },
    billingInvoiceLineItem: { findMany: vi.fn().mockResolvedValue([]) },
    billingAuditLog: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { actorUserId: "demo-draft-author" },
          { actorUserId: "demo-service-author" },
        ]),
    },
  };
  return { mocks, db: mocks as unknown as Prisma.TransactionClient };
}

describe("FraudGuard scoped financial snapshots", () => {
  it.each(["JPY", "KWD", "USD", "aud", ""])(
    "stops before allocation reads for unsupported invoice currency %s",
    async (currency) => {
      const { mocks, db } = database(currency);
      await expect(
        loadInvoiceSnapshot(db, "demo-invoice-a", scope),
      ).rejects.toMatchObject({ code: "UNSUPPORTED_INVOICE", status: 422 });
      expect(mocks.billingServiceRecord.findMany).not.toHaveBeenCalled();
      expect(mocks.billingAuditLog.findMany).not.toHaveBeenCalled();
    },
  );
  it("includes draft and service authors even before transitions or approvals exist", async () => {
    const { mocks, db } = database();
    const snapshot = await loadInvoiceSnapshot(db, "demo-invoice-a", scope);
    expect(snapshot.financialActorIds).toEqual([
      "demo-credit-author",
      "demo-draft-author",
      "demo-lock-author",
      "demo-service-author",
    ]);
    expect(mocks.billingAuditLog.findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { entityType: "BillingInvoice", entityId: "demo-invoice-a" },
          {
            entityType: "BillingServiceRecord",
            entityId: { in: ["demo-service-a"] },
          },
        ],
        actorUserId: { not: null },
      },
      select: { actorUserId: true },
      distinct: ["actorUserId"],
    });
  });

  it("limits invoice, service and related-allocation searches to the authorised organisation and participant", async () => {
    const { mocks, db } = database();
    await loadInvoiceSnapshot(db, "demo-invoice-a", scope);
    expect(mocks.billingInvoice.findFirst.mock.calls[0]![0].where).toEqual({
      id: "demo-invoice-a",
      providerId: scope.organisationId,
    });
    expect(mocks.billingServiceRecord.findMany.mock.calls[0]![0].where).toEqual(
      {
        id: { in: ["demo-service-a"] },
        organisationId: scope.organisationId,
        participantId: "demo-participant-a",
      },
    );
    expect(
      mocks.billingInvoiceLineItem.findMany.mock.calls[0]![0].where.invoice,
    ).toEqual({
      providerId: scope.organisationId,
      userId: "demo-participant-a",
      status: { notIn: ["void", "cancelled", "credited", "refunded"] },
    });
  });

  it("keeps evidence IDs and amendment values but excludes free-text care and credit reasons", async () => {
    const { mocks, db } = database();
    const snapshot = await loadInvoiceSnapshot(db, "demo-invoice-a", scope);
    expect(snapshot.lines[0]?.evidenceIds).toEqual([
      "demo-line-evidence",
      "demo-service-evidence",
    ]);
    expect(snapshot.amendments).toEqual([
      {
        id: "demo-note-a",
        status: "draft",
        amountCents: 500,
        updatedAt: "2026-12-09T01:00:00.000Z",
      },
    ]);
    expect(JSON.stringify(snapshot)).not.toContain("SENSITIVE_");
    const selection = mocks.billingInvoice.findFirst.mock.calls[0]![0].select;
    expect(selection).not.toHaveProperty("notesForBilling");
    expect(selection.creditNotes.select).not.toHaveProperty("reason");
  });

  it("stops when the invoice is outside the authorised organisation", async () => {
    const { mocks, db } = database();
    mocks.billingInvoice.findFirst.mockResolvedValue(null);
    await expect(
      loadInvoiceSnapshot(db, "demo-other-invoice", scope),
    ).rejects.toMatchObject({ status: 404 });
    expect(mocks.billingServiceRecord.findMany).not.toHaveBeenCalled();
    expect(mocks.billingAuditLog.findMany).not.toHaveBeenCalled();
  });
});
