import { randomUUID } from "node:crypto";

import type { FraudGuardCase, Prisma } from "@prisma/client";

import type { FraudGuardCaseView } from "@/components/fraudguard/types";
import { createAuditEvent } from "@/lib/audit/audit-event-service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { appendCloudEvent } from "@/lib/platform/event-outbox-service";
import { prisma } from "@/lib/prisma";

import {
  assertActiveWorkspace,
  fraudGuardScopes,
  hasScope,
  readableCaseWhere,
  reviewerAllowed,
  type FraudGuardScope,
} from "./access";
import { assertFraudGuardEnabled, FraudGuardError } from "./config";
import {
  assessInvoice,
  FRAUDGUARD_RULES_VERSION,
  invoiceDigest,
} from "./engine";
import { loadInvoiceSnapshot } from "./snapshot";
import { fraudGuardTransaction } from "./transaction";
import type {
  FraudGuardFinding,
  InvoiceSnapshot,
  ParticipantResponse,
  ReviewDecision,
} from "./types";

function notFound(): never {
  throw new FraudGuardError("NOT_FOUND", 404, "Record not found.");
}

async function readableCase(
  db: Prisma.TransactionClient,
  user: CurrentUser,
  caseId: string,
) {
  const scopes = await fraudGuardScopes(db, user);
  const record = await db.fraudGuardCase.findFirst({
    where: { id: caseId, ...readableCaseWhere(user, scopes) },
  });
  if (!record) return notFound();
  await assertActiveWorkspace(db, record);
  // Ownership can change after assessment. Historical logical references never grant current access.
  const invoice = await db.billingInvoice.findFirst({
    where: { id: record.invoiceId, providerId: record.organisationId },
    select: { userId: true },
  });
  if (
    !invoice ||
    invoice.userId !== record.participantId ||
    (invoice.userId !== user.id && !hasScope(scopes, record))
  )
    return notFound();
  return { record, scopes };
}

async function recordEvent(
  db: Prisma.TransactionClient,
  user: CurrentUser,
  record: FraudGuardCase,
  kind: string,
  payload: Prisma.InputJsonObject,
): Promise<void> {
  await db.fraudGuardCaseEvent.create({
    data: {
      tenantId: record.tenantId,
      organisationId: record.organisationId,
      caseId: record.id,
      version: record.version,
      kind,
      actorUserId: user.id,
      payloadJson: payload,
    },
  });
  await createAuditEvent({
    tx: db,
    actorUserId: user.id,
    actorRole: user.primaryRole,
    organisationId: record.organisationId,
    participantId: record.participantId,
    action: `fraudguard.${kind}`,
    entityType: "FraudGuardCase",
    entityId: record.id,
    metadata: {
      caseVersion: record.version,
      rulesVersion: record.rulesVersion,
    },
  });
  const id = randomUUID();
  await appendCloudEvent(db, {
    id,
    type: `fraudguard.case.${kind}`,
    version: 1,
    occurredAt: new Date().toISOString(),
    tenantId: record.tenantId,
    participantId: record.participantId,
    sourceModule: "fraudguard",
    sourceEntityId: record.id,
    correlationId: id,
    traceId: id,
    topic: "fraudguard.review",
    payload: {
      caseId: record.id,
      organisationId: record.organisationId,
      caseVersion: record.version,
      kind,
    },
  });
}

export async function assessBillingInvoice(
  user: CurrentUser,
  invoiceId: string,
): Promise<FraudGuardCaseView> {
  assertFraudGuardEnabled();
  const caseId = await fraudGuardTransaction(async (db) => {
    const scopes = await fraudGuardScopes(db, user);
    const invoice = await db.billingInvoice.findFirst({
      where: {
        id: invoiceId,
        OR: [
          { userId: user.id },
          { providerId: { in: scopes.map((scope) => scope.organisationId) } },
        ],
      },
      select: { id: true, providerId: true },
    });
    if (!invoice?.providerId) return notFound();
    const workspace = await db.enterpriseProviderWorkspace.findFirst({
      where: {
        organisationId: invoice.providerId,
        tenantId: { not: null },
        tenant: { status: "active" },
      },
      select: { tenantId: true, organisationId: true },
    });
    if (!workspace?.tenantId)
      throw new FraudGuardError(
        "WORKSPACE_REQUIRED",
        422,
        "This invoice needs an active billing workspace before it can be checked.",
      );
    const scope: FraudGuardScope = {
      tenantId: workspace.tenantId,
      organisationId: workspace.organisationId,
    };
    const snapshot = await loadInvoiceSnapshot(db, invoice.id, scope);
    const digest = invoiceDigest(snapshot);
    const existing = await db.fraudGuardCase.findUnique({
      where: {
        tenantId_organisationId_invoiceId_inputDigest: {
          ...scope,
          invoiceId: invoice.id,
          inputDigest: digest,
        },
      },
      select: { id: true },
    });
    if (existing) return existing.id;
    const findings = assessInvoice(snapshot);
    const record = await db.fraudGuardCase.create({
      data: {
        ...scope,
        invoiceId: invoice.id,
        participantId: snapshot.participantId,
        inputDigest: digest,
        invoiceVersion: snapshot.invoiceVersion,
        invoiceTotalCents: snapshot.totalCents,
        currency: snapshot.currency,
        rulesVersion: FRAUDGUARD_RULES_VERSION,
        createdById: user.id,
        findingsJson: findings as unknown as Prisma.InputJsonValue,
        snapshotJson: snapshot as unknown as Prisma.InputJsonValue,
      },
    });
    await recordEvent(db, user, record, "assessed", {
      findingCount: findings.length,
      inputDigest: digest,
      invoiceVersion: snapshot.invoiceVersion,
    });
    return record.id;
  });
  return getFraudGuardCase(user, caseId);
}

const responseLabels: Record<ParticipantResponse, string> = {
  matches: "The invoice matches my experience",
  partly_matches: "Only part of this matches my experience",
  not_received: "I did not receive this service",
  need_time: "I need more time",
  unsure: "I am unsure",
  independent_help: "I want independent help",
};
const reviewLabels: Record<ReviewDecision, string> = {
  valid: "Reviewer recorded the claim as valid",
  corrected: "Reviewer recorded a billing correction",
  needs_information: "Reviewer requested more information",
  escalate: "Reviewer requested further review",
};

function parseSnapshot(record: FraudGuardCase): InvoiceSnapshot {
  // Written only by assessBillingInvoice; never supplied by a browser or a webhook.
  return record.snapshotJson as unknown as InvoiceSnapshot;
}

async function toView(
  db: Prisma.TransactionClient,
  user: CurrentUser,
  record: FraudGuardCase,
  scopes: FraudGuardScope[],
): Promise<FraudGuardCaseView> {
  const original = parseSnapshot(record);
  let stale = true;
  let current: InvoiceSnapshot | null = null;
  try {
    current = await loadInvoiceSnapshot(db, record.invoiceId, record);
    stale = invoiceDigest(current) !== record.inputDigest;
  } catch (error) {
    if (!(error instanceof FraudGuardError) || error.status !== 422)
      throw error;
  }
  const events = await db.fraudGuardCaseEvent.findMany({
    where: {
      tenantId: record.tenantId,
      organisationId: record.organisationId,
      caseId: record.id,
    },
    orderBy: { version: "desc" },
    take: 100,
  });
  const isParticipant = record.participantId === user.id;
  const canReview =
    !stale &&
    record.status !== "reviewed" &&
    (await reviewerAllowed(db, user, record, scopes, [
      record.participantId,
      record.createdById,
      ...(current?.financialActorIds ?? []),
    ]));
  const latestResponse = events.find(
    (event) => event.kind === "participant_response",
  )?.payloadJson as Record<string, unknown> | undefined;
  const needsHelp =
    latestResponse?.response === "independent_help" ||
    latestResponse?.response === "not_received";
  const findings = record.findingsJson as unknown as FraudGuardFinding[];
  return {
    id: record.id,
    title: "Invoice and support review",
    invoiceLabel: original.invoiceNumber ?? "Invoice review",
    amountCents: record.invoiceTotalCents,
    currency: record.currency,
    status: record.status as FraudGuardCaseView["status"],
    version: record.version,
    snapshot: { assessedAt: record.createdAt.toISOString(), isStale: stale },
    participantMessage:
      "This is a check of billing records. It does not decide your eligibility, reduce your support, or establish fraud. Not responding does not trigger an action in FraudGuard.",
    // Do not expose internal cross-invoice references, actor IDs or participant IDs.
    findings: findings.map(
      ({
        id,
        ruleCode,
        title,
        explanation,
        observed,
        expected,
        uncertainty,
        nextStep,
      }) => ({
        id,
        ruleCode,
        title,
        explanation,
        observed,
        expected,
        uncertainty,
        nextStep,
      }),
    ),
    continuity: {
      level: needsHelp ? "needs_attention" : "routine",
      message: needsHelp
        ? "A request needs human attention. This screen has not arranged replacement support or contacted anyone. Use MapAble support or your chosen independent advocate to arrange a response."
        : "FraudGuard does not change payments or bookings. If this review could affect essential support, contact the responsible person to agree a support plan and funding route.",
    },
    events: events.map((event) => {
      const payload = event.payloadJson as Record<string, unknown>;
      const response = payload.response as ParticipantResponse | undefined;
      const decision = payload.decision as ReviewDecision | undefined;
      return {
        id: event.id,
        at: event.createdAt.toISOString(),
        label:
          event.kind === "assessed"
            ? "Invoice evidence checked"
            : event.kind === "participant_response"
              ? (response && responseLabels[response]) ||
                "Participant response recorded"
              : (decision && reviewLabels[decision]) || "Review recorded",
        detail:
          typeof payload.note === "string"
            ? payload.note
            : typeof payload.reason === "string"
              ? payload.reason
              : "The records were checked. No financial action was taken.",
      };
    }),
    capabilities: { canReview, canRespond: isParticipant },
  };
}

export async function getFraudGuardCase(
  user: CurrentUser,
  caseId: string,
): Promise<FraudGuardCaseView> {
  assertFraudGuardEnabled();
  const { record, scopes } = await readableCase(prisma, user, caseId);
  return toView(prisma, user, record, scopes);
}

export async function listFraudGuardCases(user: CurrentUser, before?: string) {
  assertFraudGuardEnabled();
  const scopes = await fraudGuardScopes(prisma, user);
  const records = await prisma.fraudGuardCase.findMany({
    where: {
      ...readableCaseWhere(user, scopes),
      ...(before ? { id: { lt: before } } : {}),
    },
    orderBy: { id: "desc" },
    take: 26,
  });
  const cases: FraudGuardCaseView[] = [];
  for (const record of records.slice(0, 25)) {
    try {
      const current = await readableCase(prisma, user, record.id);
      cases.push(await toView(prisma, user, current.record, current.scopes));
    } catch (error) {
      if (!(error instanceof FraudGuardError) || error.status !== 404)
        throw error;
    }
  }
  return {
    cases,
    mode: "advisory" as const,
    actor: { canReview: cases.some((record) => record.capabilities.canReview) },
    ...(records.length > 25 ? { nextCursor: records[24]!.id } : {}),
  };
}

async function advanceCase(
  db: Prisma.TransactionClient,
  record: FraudGuardCase,
  expectedVersion: number,
  status: string,
) {
  if (record.version !== expectedVersion)
    throw new FraudGuardError(
      "STALE_CASE",
      409,
      "This review changed. Refresh it before responding.",
    );
  const result = await db.fraudGuardCase.updateMany({
    where: {
      id: record.id,
      tenantId: record.tenantId,
      organisationId: record.organisationId,
      version: expectedVersion,
    },
    data: { version: { increment: 1 }, status },
  });
  if (result.count !== 1)
    throw new FraudGuardError(
      "STALE_CASE",
      409,
      "This review changed. Refresh it before responding.",
    );
  return { ...record, version: expectedVersion + 1, status };
}

export async function respondToFraudGuardCase(
  user: CurrentUser,
  caseId: string,
  input: {
    expectedVersion: number;
    response: ParticipantResponse;
    note?: string;
  },
): Promise<FraudGuardCaseView> {
  assertFraudGuardEnabled();
  await fraudGuardTransaction(async (db) => {
    const { record } = await readableCase(db, user, caseId);
    if (record.participantId !== user.id) return notFound();
    // Silence, uncertainty and requests for more time do not trigger a fraud finding or denial.
    const awaiting =
      input.response === "need_time" ||
      input.response === "unsure" ||
      input.response === "independent_help";
    const updated = await advanceCase(
      db,
      record,
      input.expectedVersion,
      awaiting ? "awaiting_information" : "open",
    );
    await recordEvent(db, user, updated, "participant_response", {
      response: input.response,
      note: input.note ?? "",
      invoiceVersion: record.invoiceVersion,
    });
  });
  return getFraudGuardCase(user, caseId);
}

export async function reviewFraudGuardCase(
  user: CurrentUser,
  caseId: string,
  input: {
    expectedVersion: number;
    decision: ReviewDecision;
    reason: string;
    conflictOfInterest: false;
  },
): Promise<FraudGuardCaseView> {
  assertFraudGuardEnabled();
  await fraudGuardTransaction(async (db) => {
    const { record, scopes } = await readableCase(db, user, caseId);
    const snapshot = await loadInvoiceSnapshot(db, record.invoiceId, record);
    if (record.status === "reviewed")
      throw new FraudGuardError(
        "ALREADY_REVIEWED",
        409,
        "A review has already been recorded for this case version.",
      );
    if (invoiceDigest(snapshot) !== record.inputDigest)
      throw new FraudGuardError(
        "INVOICE_CHANGED",
        409,
        "The invoice or evidence changed. Check the invoice again before recording a review.",
      );
    const allowed = await reviewerAllowed(db, user, record, scopes, [
      record.participantId,
      record.createdById,
      ...snapshot.financialActorIds,
    ]);
    if (!allowed || input.conflictOfInterest !== false)
      throw new FraudGuardError(
        "INDEPENDENT_REVIEW_REQUIRED",
        403,
        "This case requires an authorised reviewer who has no conflict of interest.",
      );
    const status =
      input.decision === "needs_information"
        ? "awaiting_information"
        : input.decision === "escalate"
          ? "escalated"
          : "reviewed";
    const updated = await advanceCase(
      db,
      record,
      input.expectedVersion,
      status,
    );
    await recordEvent(db, user, updated, "review", {
      decision: input.decision,
      reason: input.reason,
      inputDigest: record.inputDigest,
      invoiceVersion: record.invoiceVersion,
      conflictOfInterest: false,
      financialAction: "none",
    });
  });
  return getFraudGuardCase(user, caseId);
}
