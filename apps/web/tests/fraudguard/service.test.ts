import type { FraudGuardCase, Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CurrentUser } from "@/lib/auth/current-user";
import {
  FRAUDGUARD_RULES_VERSION,
  invoiceDigest,
} from "@/lib/fraudguard/engine";
import {
  assessBillingInvoice,
  getFraudGuardCase,
  listFraudGuardCases,
  respondToFraudGuardCase,
  reviewFraudGuardCase,
} from "@/lib/fraudguard/service";
import type {
  FraudGuardFinding,
  InvoiceSnapshot,
} from "@/lib/fraudguard/types";

const mocks = vi.hoisted(() => {
  const reads = {
    organisationMember: { findMany: vi.fn() },
    enterpriseProviderWorkspace: { findMany: vi.fn(), findFirst: vi.fn() },
    fraudGuardReviewerGrant: { findFirst: vi.fn() },
    billingInvoice: {
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    billingLineItem: { create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
    serviceRecord: { update: vi.fn() },
  };
  const caseReads = {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
  };
  const eventRead = vi.fn();
  const writes = () => ({
    fraudGuardCase: { ...caseReads, create: vi.fn(), updateMany: vi.fn() },
    fraudGuardCaseEvent: { findMany: eventRead, create: vi.fn() },
    auditEvent: { create: vi.fn() },
    cloudEventOutbox: { create: vi.fn() },
  });
  return {
    prisma: { ...reads, ...writes(), $transaction: vi.fn() },
    tx: { ...reads, ...writes() },
    snapshot: vi.fn(),
    headers: vi.fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/fraudguard/snapshot", () => ({
  loadInvoiceSnapshot: mocks.snapshot,
}));
vi.mock("next/headers", () => ({ headers: mocks.headers }));

const scope = {
  tenantId: "synthetic-tenant-a",
  organisationId: "synthetic-org-a",
};
const participant: CurrentUser = {
  id: "synthetic-participant",
  email: "participant@example.invalid",
  name: "Synthetic participant",
  phone: null,
  timezone: "Australia/Sydney",
  locale: "en-AU",
  primaryRole: "participant",
  roles: ["participant"],
};
const reviewer: CurrentUser = {
  ...participant,
  id: "synthetic-reviewer",
  email: "reviewer@example.invalid",
  name: "Synthetic reviewer",
  primaryRole: "provider_admin",
  roles: ["provider_admin"],
};
const reviewInput = {
  expectedVersion: 1,
  decision: "valid" as const,
  reason: "Service record and invoice reconciled by an independent reviewer.",
  conflictOfInterest: false as const,
};

function makeSnapshot(): InvoiceSnapshot {
  return {
    ...scope,
    invoiceId: "synthetic-invoice",
    participantId: participant.id,
    invoiceNumber: "SYNTHETIC-1001",
    invoiceVersion: 3,
    currency: "AUD",
    status: "submitted",
    subtotalCents: 6200,
    totalCents: 6200,
    platformFeeCents: 0,
    gstCents: 0,
    coPaymentCents: 0,
    creditCents: 0,
    discountCents: 0,
    disputed: false,
    lines: [
      {
        id: "internal-line",
        quantity: "1",
        unitAmountCents: 6200,
        totalCents: 6200,
        unit: "hour",
        lineType: "service",
        supportItemCode: "synthetic-code",
        serviceDate: "2026-12-01",
        serviceRecordId: "internal-service",
        recipientId: participant.id,
        evidenceStatus: "available",
        evidenceIds: ["private-evidence-reference"],
        validationStatus: "valid",
        policyVersionId: "policy-1",
      },
    ],
    serviceRecords: [
      {
        id: "internal-service",
        quantity: "1",
        unit: "hour",
        supportItemCode: "synthetic-code",
        workerOrProviderId: "internal-worker",
        status: "completed",
        evidenceIds: ["private-evidence-reference"],
      },
    ],
    otherAllocations: [],
    allocationSearchComplete: true,
    financialActorIds: ["synthetic-invoice-author"],
  };
}

let snapshot: InvoiceSnapshot;
let record: FraudGuardCase;
let events: Array<{
  id: string;
  version: number;
  kind: string;
  payloadJson: Prisma.JsonValue;
  createdAt: Date;
}>;
let invoiceOwner: string;
let staffScopes: Array<typeof scope>;

function caseMatches(where: any) {
  return (
    where.id === record.id &&
    where.OR.some(
      (alternative: any) =>
        alternative.participantId === record.participantId ||
        (alternative.tenantId === record.tenantId &&
          alternative.organisationId === record.organisationId),
    )
  );
}

function expectNoDomainWrites() {
  for (const fn of [
    mocks.tx.billingInvoice.update,
    mocks.tx.billingInvoice.updateMany,
    mocks.tx.billingInvoice.create,
    mocks.tx.billingLineItem.create,
    mocks.tx.billingLineItem.update,
    mocks.tx.billingLineItem.deleteMany,
    mocks.tx.serviceRecord.update,
  ])
    expect(fn).not.toHaveBeenCalled();
}

function expectNoReviewWrites() {
  expect(mocks.tx.fraudGuardCase.updateMany).not.toHaveBeenCalled();
  expect(mocks.tx.fraudGuardCaseEvent.create).not.toHaveBeenCalled();
  expect(mocks.tx.auditEvent.create).not.toHaveBeenCalled();
  expect(mocks.tx.cloudEventOutbox.create).not.toHaveBeenCalled();
  expectNoDomainWrites();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MAPABLE_FRAUDGUARD_MODE", "advisory");
  snapshot = makeSnapshot();
  invoiceOwner = participant.id;
  staffScopes = [scope];
  events = [];
  record = {
    id: "synthetic-case",
    ...scope,
    invoiceId: snapshot.invoiceId,
    participantId: participant.id,
    inputDigest: invoiceDigest(snapshot),
    invoiceVersion: snapshot.invoiceVersion,
    invoiceTotalCents: snapshot.totalCents,
    currency: snapshot.currency,
    rulesVersion: FRAUDGUARD_RULES_VERSION,
    status: "open",
    version: 1,
    findingsJson: [],
    snapshotJson: snapshot as unknown as Prisma.JsonValue,
    createdById: "synthetic-assessor",
    createdAt: new Date("2026-12-01T01:00:00Z"),
    updatedAt: new Date("2026-12-01T01:00:00Z"),
  };
  mocks.headers.mockResolvedValue(new Headers());
  mocks.snapshot.mockImplementation(async () => structuredClone(snapshot));
  mocks.tx.organisationMember.findMany.mockImplementation(async ({ where }) =>
    where.userId === reviewer.id
      ? [
          {
            organisationId: staffScopes[0]?.organisationId,
            role: "provider_admin",
          },
        ]
      : [],
  );
  mocks.tx.enterpriseProviderWorkspace.findMany.mockImplementation(
    async () => staffScopes,
  );
  mocks.tx.enterpriseProviderWorkspace.findFirst.mockImplementation(
    async ({ where }) =>
      where.organisationId === record.organisationId &&
      (typeof where.tenantId !== "string" || where.tenantId === record.tenantId)
        ? { tenantId: record.tenantId, organisationId: record.organisationId }
        : null,
  );
  mocks.tx.fraudGuardReviewerGrant.findFirst.mockResolvedValue({
    id: "synthetic-grant",
  });
  mocks.tx.billingInvoice.findFirst.mockResolvedValue({
    id: snapshot.invoiceId,
    providerId: scope.organisationId,
    userId: invoiceOwner,
  });
  mocks.tx.fraudGuardCase.findFirst.mockImplementation(async ({ where }) =>
    caseMatches(where) ? structuredClone(record) : null,
  );
  mocks.tx.fraudGuardCase.findMany.mockImplementation(async () => [
    structuredClone(record),
  ]);
  mocks.tx.fraudGuardCase.findUnique.mockResolvedValue(null);
  mocks.tx.fraudGuardCaseEvent.findMany.mockImplementation(async () =>
    [...events].sort((a, b) => b.version - a.version),
  );
  mocks.tx.fraudGuardCase.updateMany.mockImplementation(
    async ({ where, data }) => {
      if (where.version !== record.version) return { count: 0 };
      record = {
        ...record,
        version: record.version + data.version.increment,
        status: data.status,
      };
      return { count: 1 };
    },
  );
  mocks.tx.fraudGuardCase.create.mockImplementation(async ({ data }) => {
    record = { ...record, ...data };
    return structuredClone(record);
  });
  mocks.tx.fraudGuardCaseEvent.create.mockImplementation(async ({ data }) => {
    const event = {
      ...data,
      id: `synthetic-event-${events.length + 1}`,
      createdAt: new Date("2026-12-02T01:00:00Z"),
    };
    events.push(event);
    return event;
  });
  mocks.tx.auditEvent.create.mockResolvedValue({ id: "synthetic-audit" });
  mocks.tx.cloudEventOutbox.create.mockResolvedValue({
    id: "synthetic-outbox",
  });
  // This is a service contract test, not a database rollback simulator. Real database
  // isolation, constraints and rollback must be verified with PostgreSQL before rollout.
  mocks.prisma.$transaction.mockImplementation(async (work) => work(mocks.tx));
  for (const fn of [
    mocks.prisma.fraudGuardCase.create,
    mocks.prisma.fraudGuardCase.updateMany,
    mocks.prisma.fraudGuardCaseEvent.create,
    mocks.prisma.auditEvent.create,
    mocks.prisma.cloudEventOutbox.create,
    mocks.tx.billingInvoice.update,
    mocks.tx.billingInvoice.updateMany,
    mocks.tx.billingInvoice.create,
    mocks.tx.billingLineItem.create,
    mocks.tx.billingLineItem.update,
    mocks.tx.billingLineItem.deleteMany,
    mocks.tx.serviceRecord.update,
  ])
    fn.mockRejectedValue(
      new Error("Unexpected write outside the advisory transaction"),
    );
});

afterEach(() => vi.unstubAllEnvs());

describe("FraudGuard service ownership and safe projections", () => {
  it("lets a participant read their own case without a provider membership and strips internal evidence and actor references", async () => {
    record.organisationId = "synthetic-other-provider";
    record.tenantId = "synthetic-other-tenant";
    snapshot = {
      ...snapshot,
      organisationId: record.organisationId,
      tenantId: record.tenantId,
      currency: "USD",
    };
    record.currency = "USD";
    record.inputDigest = invoiceDigest(snapshot);
    record.snapshotJson = snapshot as unknown as Prisma.JsonValue;
    const finding: FraudGuardFinding = {
      id: "synthetic-finding",
      ruleCode: "synthetic-rule",
      ruleVersion: "1",
      title: "Check the allocation",
      explanation: "There may be a correction.",
      observed: "One allocation is recorded.",
      expected: "Reconciled billing.",
      uncertainty: "A later correction may exist.",
      nextStep: "Ask a reviewer to check.",
      evidenceIds: ["private-evidence-reference"],
      lineIds: ["internal-line"],
    };
    record.findingsJson = [finding] as unknown as Prisma.JsonValue;
    const view = await getFraudGuardCase(participant, record.id);
    expect(view.capabilities).toEqual({ canReview: false, canRespond: true });
    expect(view.currency).toBe("USD");
    expect(view.snapshot.isStale).toBe(false);
    for (const hidden of [
      participant.id,
      record.tenantId,
      record.organisationId,
      "private-evidence-reference",
      "internal-line",
      "synthetic-invoice-author",
    ])
      expect(JSON.stringify(view)).not.toContain(hidden);
    expect(mocks.tx.fraudGuardCase.findFirst).toHaveBeenCalledWith({
      where: { id: record.id, OR: [{ participantId: participant.id }] },
    });
    expectNoReviewWrites();
  });

  it("rejects a global administrator with no membership and rejects another organisation's case", async () => {
    const admin = {
      ...reviewer,
      id: "synthetic-admin",
      primaryRole: "mapable_admin" as const,
      roles: ["mapable_admin" as const],
    };
    await expect(getFraudGuardCase(admin, record.id)).rejects.toMatchObject({
      status: 404,
    });
    staffScopes = [{ ...scope, organisationId: "synthetic-org-b" }];
    await expect(getFraudGuardCase(reviewer, record.id)).rejects.toMatchObject({
      status: 404,
    });
    expect(mocks.snapshot).not.toHaveBeenCalled();
    expectNoReviewWrites();
  });

  it("rechecks current invoice ownership and omits transferred cases from a participant's list", async () => {
    invoiceOwner = "synthetic-new-owner";
    mocks.tx.billingInvoice.findFirst.mockResolvedValue({
      userId: invoiceOwner,
    });
    await expect(
      getFraudGuardCase(participant, record.id),
    ).rejects.toMatchObject({ status: 404 });
    expect((await listFraudGuardCases(participant)).cases).toEqual([]);
    expect(mocks.snapshot).not.toHaveBeenCalled();
    expectNoReviewWrites();
  });

  it("does not treat silence or simply reading a case as consent, denial or a financial event", async () => {
    const view = await getFraudGuardCase(participant, record.id);
    expect(view.status).toBe("open");
    expect(view.events).toEqual([]);
    expect(view.participantMessage).toContain(
      "Not responding does not trigger an action in FraudGuard.",
    );
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
    expectNoReviewWrites();
  });

  it("fails closed before touching the database when the feature is off", async () => {
    vi.stubEnv("MAPABLE_FRAUDGUARD_MODE", "off");
    await expect(listFraudGuardCases(participant)).rejects.toMatchObject({
      status: 503,
      code: "FRAUDGUARD_DISABLED",
    });
    await expect(
      respondToFraudGuardCase(participant, record.id, {
        expectedVersion: 1,
        response: "matches",
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(mocks.tx.organisationMember.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
    expectNoReviewWrites();
  });
});

describe("FraudGuard review authorisation and concurrency", () => {
  it.each(["participant", "case creator", "financial author"])(
    "blocks a %s from reviewing even when an active grant exists",
    async (actor) => {
      let user = reviewer;
      if (actor === "participant") {
        user = participant;
        mocks.tx.organisationMember.findMany.mockResolvedValue([
          { organisationId: scope.organisationId, role: "provider_admin" },
        ]);
      } else if (actor === "case creator") {
        record.createdById = reviewer.id;
      } else {
        snapshot.financialActorIds = [reviewer.id];
        record.inputDigest = invoiceDigest(snapshot);
      }
      await expect(
        reviewFraudGuardCase(user, record.id, reviewInput),
      ).rejects.toMatchObject({
        status: 403,
        code: "INDEPENDENT_REVIEW_REQUIRED",
      });
      expect(mocks.tx.fraudGuardReviewerGrant.findFirst).not.toHaveBeenCalled();
      expectNoReviewWrites();
    },
  );

  it("requires the database grant as well as the browser's conflict attestation", async () => {
    mocks.tx.fraudGuardReviewerGrant.findFirst.mockResolvedValue(null);
    await expect(
      reviewFraudGuardCase(reviewer, record.id, reviewInput),
    ).rejects.toMatchObject({ status: 403 });
    expectNoReviewWrites();
  });

  it("rejects changed evidence even if the invoice version has not changed", async () => {
    snapshot.lines[0]!.evidenceIds = ["replacement-evidence"];
    expect(snapshot.invoiceVersion).toBe(record.invoiceVersion);
    await expect(
      reviewFraudGuardCase(reviewer, record.id, reviewInput),
    ).rejects.toMatchObject({ status: 409, code: "INVOICE_CHANGED" });
    const view = await getFraudGuardCase(participant, record.id);
    expect(view.snapshot.isStale).toBe(true);
    expect(view.capabilities).toEqual({ canRespond: true, canReview: false });
    expectNoReviewWrites();
  });

  it("rejects a stale client version before any case write", async () => {
    await expect(
      reviewFraudGuardCase(reviewer, record.id, {
        ...reviewInput,
        expectedVersion: 0,
      }),
    ).rejects.toMatchObject({ status: 409, code: "STALE_CASE" });
    expectNoReviewWrites();
  });

  it("rejects a lost compare-and-swap race without emitting a review, audit or outbox event", async () => {
    mocks.tx.fraudGuardCase.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      reviewFraudGuardCase(reviewer, record.id, reviewInput),
    ).rejects.toMatchObject({ status: 409, code: "STALE_CASE" });
    expect(mocks.tx.fraudGuardCase.updateMany).toHaveBeenCalledWith({
      where: { id: record.id, ...scope, version: 1 },
      data: { version: { increment: 1 }, status: "reviewed" },
    });
    expect(mocks.tx.fraudGuardCaseEvent.create).not.toHaveBeenCalled();
    expect(mocks.tx.auditEvent.create).not.toHaveBeenCalled();
    expect(mocks.tx.cloudEventOutbox.create).not.toHaveBeenCalled();
    expectNoDomainWrites();
  });

  it("records the decision, audit and minimal outbox envelope on one serializable transaction, without moving money", async () => {
    const view = await reviewFraudGuardCase(reviewer, record.id, reviewInput);
    expect(view.status).toBe("reviewed");
    expect(view.version).toBe(2);
    expect(view.capabilities.canReview).toBe(false);
    expect(mocks.prisma.$transaction).toHaveBeenCalledExactlyOnceWith(
      expect.any(Function),
      { isolationLevel: "Serializable", maxWait: 5000, timeout: 15000 },
    );
    expect(mocks.tx.fraudGuardCaseEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ...scope,
        caseId: record.id,
        version: 2,
        actorUserId: reviewer.id,
        kind: "review",
        payloadJson: expect.objectContaining({
          decision: "valid",
          reason: reviewInput.reason,
          financialAction: "none",
        }),
      }),
    });
    expect(mocks.tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "fraudguard.review",
        entityId: record.id,
        metadata: { caseVersion: 2, rulesVersion: FRAUDGUARD_RULES_VERSION },
      }),
    });
    expect(mocks.tx.cloudEventOutbox.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: scope.tenantId,
        eventType: "fraudguard.case.review",
        sourceModule: "fraudguard",
        topic: "fraudguard.review",
        payloadJson: {
          caseId: record.id,
          organisationId: scope.organisationId,
          caseVersion: 2,
          kind: "review",
        },
      }),
    });
    expect(
      JSON.stringify(mocks.tx.cloudEventOutbox.create.mock.calls),
    ).not.toContain(reviewInput.reason);
    for (const fn of [
      mocks.prisma.fraudGuardCase.updateMany,
      mocks.prisma.fraudGuardCaseEvent.create,
      mocks.prisma.auditEvent.create,
      mocks.prisma.cloudEventOutbox.create,
    ])
      expect(fn).not.toHaveBeenCalled();
    expectNoDomainWrites();
  });

  it.each(["audit", "outbox"])(
    "does not report success when the %s write fails within the transaction",
    async (failure) => {
      const error = new Error(`synthetic ${failure} failure`);
      const failedWrite =
        failure === "audit"
          ? mocks.tx.auditEvent.create
          : mocks.tx.cloudEventOutbox.create;
      failedWrite.mockRejectedValue(error);
      await expect(
        reviewFraudGuardCase(reviewer, record.id, reviewInput),
      ).rejects.toBe(error);
      expect(mocks.prisma.$transaction).toHaveBeenCalledTimes(1);
      if (failure === "audit")
        expect(mocks.tx.cloudEventOutbox.create).not.toHaveBeenCalled();
      expectNoDomainWrites();
    },
  );
});

describe("FraudGuard participant responses and repeat assessments", () => {
  it.each(["need_time", "unsure", "independent_help"] as const)(
    "records %s as a request for human attention without a denial or financial mutation",
    async (response) => {
      const view = await respondToFraudGuardCase(participant, record.id, {
        expectedVersion: 1,
        response,
        note: "My communication support is unavailable today.",
      });
      expect(view.status).toBe("awaiting_information");
      expect(view.version).toBe(2);
      expect(view.findings).toEqual([]);
      expect(view.capabilities.canRespond).toBe(true);
      expect(mocks.tx.fraudGuardCaseEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          kind: "participant_response",
          actorUserId: participant.id,
          payloadJson: expect.objectContaining({ response }),
        }),
      });
      if (response === "independent_help") {
        expect(view.continuity.level).toBe("needs_attention");
        expect(view.continuity.message).toContain(
          "has not arranged replacement support or contacted anyone",
        );
      }
      expectNoDomainWrites();
    },
  );

  it("prevents a provider reviewer from recording the participant's response", async () => {
    await expect(
      respondToFraudGuardCase(reviewer, record.id, {
        expectedVersion: 1,
        response: "matches",
      }),
    ).rejects.toMatchObject({ status: 404 });
    expectNoReviewWrites();
  });

  it("reuses an unchanged scoped invoice assessment without duplicate events", async () => {
    mocks.tx.fraudGuardCase.findUnique.mockResolvedValue({ id: record.id });
    const view = await assessBillingInvoice(participant, snapshot.invoiceId);
    expect(view.id).toBe(record.id);
    expect(mocks.tx.fraudGuardCase.findUnique).toHaveBeenCalledWith({
      where: {
        tenantId_organisationId_invoiceId_inputDigest: {
          ...scope,
          invoiceId: snapshot.invoiceId,
          inputDigest: invoiceDigest(snapshot),
        },
      },
      select: { id: true },
    });
    expect(mocks.tx.fraudGuardCase.create).not.toHaveBeenCalled();
    expectNoReviewWrites();
  });
});
