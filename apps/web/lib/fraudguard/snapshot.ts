import type { Prisma } from "@prisma/client";

import type { FraudGuardScope } from "./access";
import { FraudGuardError } from "./config";
import { assertSupportedInvoiceCurrency } from "./engine";
import type { InvoiceLineSnapshot, InvoiceSnapshot } from "./types";

const lineSelection = {
  id: true,
  quantity: true,
  unitAmountCents: true,
  totalCents: true,
  unit: true,
  lineType: true,
  ndisLineItem: true,
  serviceDate: true,
  serviceRecordId: true,
  recipientId: true,
  evidenceStatus: true,
  validationStatus: true,
  policyVersionId: true,
  evidence: { select: { id: true }, orderBy: { id: "asc" as const } },
} satisfies Prisma.BillingInvoiceLineItemSelect;
const amendmentSelection = {
  id: true,
  status: true,
  amountCents: true,
  updatedAt: true,
} satisfies Prisma.BillingCreditNoteSelect;
type SelectedLine = Prisma.BillingInvoiceLineItemGetPayload<{
  select: typeof lineSelection;
}>;

function lineSnapshot(line: SelectedLine): InvoiceLineSnapshot {
  return {
    id: line.id,
    quantity: line.quantity.toFixed(),
    unitAmountCents: line.unitAmountCents,
    totalCents: line.totalCents,
    unit: line.unit,
    lineType: line.lineType,
    supportItemCode: line.ndisLineItem,
    serviceDate: line.serviceDate?.toISOString() ?? null,
    serviceRecordId: line.serviceRecordId,
    recipientId: line.recipientId,
    evidenceStatus: line.evidenceStatus,
    evidenceIds: line.evidence.map((item) => item.id),
    validationStatus: line.validationStatus,
    policyVersionId: line.policyVersionId,
  };
}

/** Load only financial facts and evidence references, never care notes or diagnosis. */
export async function loadInvoiceSnapshot(
  db: Prisma.TransactionClient,
  invoiceId: string,
  scope: FraudGuardScope,
): Promise<InvoiceSnapshot> {
  const invoice = await db.billingInvoice.findFirst({
    where: { id: invoiceId, providerId: scope.organisationId },
    select: {
      id: true,
      userId: true,
      invoiceNumber: true,
      draftVersion: true,
      currency: true,
      status: true,
      subtotalCents: true,
      totalCents: true,
      platformFeeCents: true,
      gstCents: true,
      coPaymentCents: true,
      creditCents: true,
      discountCents: true,
      disputedAt: true,
      creditNotes: {
        select: { ...amendmentSelection, createdById: true },
        orderBy: { id: "asc" },
      },
      lineItems: { select: lineSelection, orderBy: { id: "asc" }, take: 501 },
      transitions: { select: { actorId: true }, orderBy: { id: "asc" } },
      approvals: { select: { actorId: true }, orderBy: { id: "asc" } },
    },
  });
  if (!invoice)
    throw new FraudGuardError("NOT_FOUND", 404, "Invoice not found.");
  if (invoice.lineItems.length > 500)
    throw new FraudGuardError(
      "MANUAL_RECONCILIATION_REQUIRED",
      422,
      "This invoice needs a manual reconciliation because it has more than 500 lines.",
    );
  assertSupportedInvoiceCurrency(invoice.currency);
  if (invoice.totalCents < 0)
    throw new FraudGuardError(
      "UNSUPPORTED_INVOICE",
      422,
      "This invoice needs a manual check of its credit structure.",
    );
  const serviceRecordIds = [
    ...new Set(
      invoice.lineItems.flatMap((line) =>
        line.serviceRecordId ? [line.serviceRecordId] : [],
      ),
    ),
  ];
  const records = serviceRecordIds.length
    ? await db.billingServiceRecord.findMany({
        where: {
          id: { in: serviceRecordIds },
          organisationId: scope.organisationId,
          participantId: invoice.userId,
        },
        select: {
          id: true,
          quantity: true,
          unit: true,
          supportItemCode: true,
          workerOrProviderId: true,
          status: true,
          lockedByUserId: true,
          evidence: { select: { id: true }, orderBy: { id: "asc" } },
        },
        orderBy: { id: "asc" },
      })
    : [];
  const otherLines = records.length
    ? await db.billingInvoiceLineItem.findMany({
        where: {
          serviceRecordId: { in: records.map((record) => record.id) },
          invoiceId: { not: invoice.id },
          invoice: {
            providerId: scope.organisationId,
            userId: invoice.userId,
            status: { notIn: ["void", "cancelled", "credited", "refunded"] },
          },
        },
        select: {
          ...lineSelection,
          invoiceId: true,
          invoice: {
            select: {
              status: true,
              creditCents: true,
              creditNotes: {
                select: amendmentSelection,
                orderBy: { id: "asc" },
              },
              lineItems: {
                where: {
                  OR: [
                    { totalCents: { lt: 0 } },
                    { lineType: { in: ["refund", "adjustment"] } },
                  ],
                },
                select: { id: true },
                take: 1,
              },
            },
          },
        },
        orderBy: { id: "asc" },
        take: 501,
      })
    : [];
  // Draft authors and service-record preparers are recorded in the existing
  // financial audit, even when no invoice transition or approval exists yet.
  // Entity IDs have already been resolved within this organisation/participant.
  const financialActors = await db.billingAuditLog.findMany({
    where: {
      OR: [
        { entityType: "BillingInvoice", entityId: invoice.id },
        ...(records.length
          ? [
              {
                entityType: "BillingServiceRecord",
                entityId: { in: records.map((record) => record.id) },
              },
            ]
          : []),
      ],
      actorUserId: { not: null },
    },
    select: { actorUserId: true },
    distinct: ["actorUserId"],
  });
  const lines = invoice.lineItems.map(lineSnapshot).map((line) => {
    const record = records.find(
      (candidate) => candidate.id === line.serviceRecordId,
    );
    return {
      ...line,
      evidenceIds: [
        ...new Set([
          ...line.evidenceIds,
          ...(record?.evidence.map((evidence) => evidence.id) ?? []),
        ]),
      ].sort(),
    };
  });
  return {
    invoiceId: invoice.id,
    ...scope,
    participantId: invoice.userId,
    invoiceNumber: invoice.invoiceNumber,
    invoiceVersion: invoice.draftVersion,
    currency: invoice.currency,
    status: invoice.status,
    subtotalCents: invoice.subtotalCents,
    totalCents: invoice.totalCents,
    platformFeeCents: invoice.platformFeeCents,
    gstCents: invoice.gstCents,
    coPaymentCents: invoice.coPaymentCents,
    creditCents: invoice.creditCents,
    discountCents: invoice.discountCents,
    disputed: Boolean(invoice.disputedAt) || invoice.status === "disputed",
    amendments: invoice.creditNotes.map(
      ({ id, status, amountCents, updatedAt }) => ({
        id,
        status,
        amountCents,
        updatedAt: updatedAt.toISOString(),
      }),
    ),
    lines,
    serviceRecords: records.map((record) => ({
      id: record.id,
      quantity: record.quantity.toFixed(),
      unit: record.unit,
      supportItemCode: record.supportItemCode,
      workerOrProviderId: record.workerOrProviderId,
      status: record.status,
      evidenceIds: record.evidence.map((evidence) => evidence.id),
    })),
    otherAllocations: otherLines.slice(0, 500).map((line) => ({
      ...lineSnapshot(line),
      invoiceId: line.invoiceId,
      invoiceStatus: line.invoice.status,
      invoiceCreditCents: line.invoice.creditCents,
      invoiceAmendments: line.invoice.creditNotes.map(
        ({ id, status, amountCents, updatedAt }) => ({
          id,
          status,
          amountCents,
          updatedAt: updatedAt.toISOString(),
        }),
      ),
      invoiceHasAdjustmentLines: line.invoice.lineItems.length > 0,
    })),
    allocationSearchComplete: otherLines.length <= 500,
    financialActorIds: [
      ...new Set([
        ...[...invoice.transitions, ...invoice.approvals].flatMap((row) =>
          row.actorId ? [row.actorId] : [],
        ),
        ...financialActors.flatMap((row) =>
          row.actorUserId ? [row.actorUserId] : [],
        ),
        ...records.flatMap((record) =>
          record.lockedByUserId ? [record.lockedByUserId] : [],
        ),
        ...invoice.creditNotes.flatMap((note) =>
          note.createdById ? [note.createdById] : [],
        ),
      ]),
    ].sort(),
  };
}
