import type { MapAbleUserRole, Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  findUnique: vi.fn(),
  committedFindUnique: vi.fn(),
  create: vi.fn(),
  queryRaw: vi.fn(),
  executeRaw: vi.fn(),
  eligible: vi.fn(),
  audit: vi.fn(),
  consent: vi.fn(),
  notify: vi.fn(),
  calendar: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: mocks.transaction,
    careRequest: {
      findUnique: mocks.committedFindUnique,
      create: mocks.create,
    },
  },
}));
vi.mock("@/lib/local/catalogue-query", () => ({
  getPersistentLocalOfferingForRequest: mocks.eligible,
}));
vi.mock("@/lib/local/discovery-service", () => ({
  getLocalOfferingForRequest: vi.fn(),
}));
vi.mock("@/lib/audit/audit-event-service", () => ({
  createAuditEvent: mocks.audit,
}));
vi.mock("@/lib/consent/consent-service", () => ({
  checkConsent: mocks.consent,
}));
vi.mock("@/lib/notifications/notification-service", () => ({
  notifyUser: mocks.notify,
}));
vi.mock("@/lib/calendar/calendar-service", () => ({
  syncCalendarForCareRequest: mocks.calendar,
}));

import * as careOwner from "@/lib/care/care-request-service";
import {
  createLocalCareRequestV2,
  localCareV2CommandIdentity,
} from "@/lib/care/local-request-v2-service";
import {
  LOCAL_CATALOGUE_POLICY_VERSION,
  localCareRequestV2Schema,
  type LocalCareRequestV2,
  type LocalOfferingV2,
} from "@/lib/local/catalogue-contracts";
import type { LocalPersistentRequestQuery } from "@/lib/local/catalogue-query";
import {
  buildLocalCriteriaHash,
  createLocalReviewToken,
  type LocalReviewFacts,
} from "@/lib/local/catalogue-tokens";

const NOW = new Date("2026-12-14T01:00:00.000Z");
const actor = {
  id: "participant-one",
  primaryRole: "participant" as const,
  roles: ["participant" as const],
};
const coreCreate = vi.spyOn(careOwner, "createCareRequest");
const tx = {
  careRequest: { findUnique: mocks.findUnique, create: mocks.create },
  $queryRaw: mocks.queryRaw,
  $executeRaw: mocks.executeRaw,
};
type SavedRecord = {
  id: string;
  participantId: string;
  status: string;
  assignedOrganisationId: string | null;
  bookingId: string | null;
  careBooking: { id: string } | null;
  shareAccessibility: boolean;
  intakeMetadata: Record<string, unknown>;
  [key: string]: unknown;
};
let records: Map<string, SavedRecord>;
let events: string[];
let lockedUser: { id: string; primaryRole: MapAbleUserRole } | null;
let lockedRoles: MapAbleUserRole[];
let afterEvidenceLock: (() => void) | undefined;
let input: LocalCareRequestV2;
let facts: LocalReviewFacts;
let offering: LocalOfferingV2;
function criteria(command: LocalCareRequestV2): LocalPersistentRequestQuery {
  return {
    offeringId: command.source.offeringId,
    coverageId: command.source.coverageId,
    reviewKeyId: "synthetic-v2",
    suburb: command.suburb,
    state: command.state,
    ...command.searchCriteria,
    deliveryMode: command.deliveryMode,
  };
}
function match(query: LocalPersistentRequestQuery = criteria(input)) {
  return {
    offering,
    reviewFacts: {
      ...facts,
      criteriaHash: buildLocalCriteriaHash(
        query,
        query.coverageId,
        query.reviewKeyId,
      ),
    },
    eligibilityCheckedAt: new Date(),
  };
}
function getSaved() {
  const record = [...records.values()][0];
  if (!record) throw new Error("Test did not create a draft");
  return record;
}
function lockName(sql: Prisma.Sql) {
  const text = sql.sql.replace(/\s+/g, " ").trim();
  if (text.includes('FROM "Organisation" AS organisation'))
    return "lock:organisation";
  if (text.includes('FROM "User" WHERE')) return "lock:actor";
  if (text.includes('FROM "UserRoleAssignment"')) return "lock:roles";
  if (text.startsWith("SELECT id FROM provider_service_offerings"))
    return "lock:offering";
  if (text.startsWith('SELECT "offeringId" FROM local_catalogue_entries'))
    return "lock:entry";
  if (text.startsWith("SELECT id FROM local_publication_grants"))
    return "lock:grant";
  if (text.startsWith("SELECT id FROM local_coverages")) return "lock:coverage";
  if (text.startsWith("SELECT id FROM local_feature_assertions"))
    return "lock:assertions";
  if (text.startsWith("SELECT id FROM provider_capability_evidence"))
    return "lock:evidence";
  throw new Error(`Unexpected test database statement: ${text}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
  vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "true");
  vi.stubEnv("MAPABLE_LOCAL_CATALOGUE_MODE", "persistent");
  vi.stubEnv("MAPABLE_LOCAL_TOKEN_ACTIVE_KEY_ID", "synthetic-v2");
  vi.stubEnv(
    "MAPABLE_LOCAL_TOKEN_KEYS",
    JSON.stringify({ "synthetic-v2": Buffer.alloc(32, 31).toString("base64") }),
  );
  records = new Map();
  events = [];
  afterEvidenceLock = undefined;
  lockedUser = { id: actor.id, primaryRole: "participant" };
  lockedRoles = ["participant"];
  input = localCareRequestV2Schema.parse({
    version: 2,
    source: {
      offeringId: "offering-one",
      revisionId: "revision-one",
      coverageId: "coverage-one",
      publicationVersion: 4,
      publicContentHash: "a".repeat(64),
      reviewToken: "replaced-with-real-signed-token",
    },
    suburb: "Mount Druitt",
    state: "NSW",
    searchCriteria: {
      serviceType: "community_access",
      accessFeatures: ["step_free", "accessible toilet"],
      communicationCapabilities: ["AAC", "Auslan"],
    },
    deliveryMode: "AT_PARTICIPANT",
    requestType: "community_access",
    title: "My private support draft",
    description: "I would like to discuss weekly community support.",
    idempotencyKey: "7757a831-ee14-49c4-9923-f30f3b2ac85c",
    reviewed: true,
  });
  facts = {
    offeringId: input.source.offeringId,
    revisionId: input.source.revisionId,
    coverageId: input.source.coverageId,
    publicationVersion: input.source.publicationVersion,
    publicContentHash: input.source.publicContentHash,
    grantId: "grant-one",
    grantVersion: 1,
    decisionId: "decision-one",
    coverageEvidenceDigest: "b".repeat(64),
    criteriaHash: buildLocalCriteriaHash(
      criteria(input),
      input.source.coverageId,
    ),
    policyVersion: LOCAL_CATALOGUE_POLICY_VERSION,
  };
  input.source.reviewToken = createLocalReviewToken(facts, NOW);
  offering = {
    offeringId: input.source.offeringId,
    organisationId: "org-one",
    organisationName: "Synthetic provider",
    title: "Synthetic community support",
    description: "Synthetic public description.",
    serviceType: "community access",
    publication: {
      revisionId: facts.revisionId,
      version: facts.publicationVersion,
      publicContentHash: facts.publicContentHash,
      publishedUnder: "provider_permission_and_operator_approval",
    },
    matchedCoverage: {
      coverageId: facts.coverageId,
      locality: { suburb: "mount druitt", state: "NSW" },
      scopeLabel: "Synthetic Mount Druitt setting",
      deliveryMode: "AT_PARTICIPANT",
      assertedAt: NOW.toISOString(),
      expiresAt: "2027-01-14T01:00:00.000Z",
      features: [],
    },
    hasOtherMatchingCoverage: false,
    checkedAt: NOW.toISOString(),
    reviewToken: input.source.reviewToken,
    availability: "unknown",
    action: "review_private_care_draft",
  };
  mocks.findUnique.mockImplementation(
    async ({ where }: { where: { id: string } }) => {
      events.push("receipt:read");
      return records.get(where.id) ?? null;
    },
  );
  mocks.committedFindUnique.mockImplementation(
    async ({ where }: { where: { id: string } }) => {
      events.push("receipt:committed-read");
      return records.get(where.id) ?? null;
    },
  );
  mocks.create.mockImplementation(
    async ({
      data,
    }: {
      data: Pick<
        SavedRecord,
        | "id"
        | "participantId"
        | "status"
        | "shareAccessibility"
        | "intakeMetadata"
      > &
        Record<string, unknown>;
    }) => {
      events.push("care:create");
      const record = {
        assignedOrganisationId: null,
        bookingId: null,
        careBooking: null,
        ...data,
      };
      records.set(record.id, record);
      return record;
    },
  );
  mocks.audit.mockImplementation(async () => {
    events.push("care:audit");
  });
  mocks.consent.mockResolvedValue(false);
  mocks.executeRaw.mockImplementation(async () => {
    events.push("lock:timeout");
    return 0;
  });
  mocks.queryRaw.mockImplementation(async (sql: Prisma.Sql) => {
    const name = lockName(sql);
    events.push(name);
    if (name === "lock:organisation") return [{ id: "org-one" }];
    if (name === "lock:actor") return lockedUser ? [lockedUser] : [];
    if (name === "lock:roles") return lockedRoles.map((role) => ({ role }));
    if (name === "lock:evidence") afterEvidenceLock?.();
    return [];
  });
  mocks.eligible.mockImplementation(
    async (query: LocalPersistentRequestQuery) => {
      events.push("catalogue:revalidate");
      return match(query);
    },
  );
  mocks.transaction.mockImplementation(
    async (command: (client: typeof tx) => Promise<unknown>) => {
      const before = new Map(records);
      events.push("transaction:start");
      try {
        const result = await command(tx);
        events.push("transaction:commit");
        return result;
      } catch (error) {
        records = before;
        events.push("transaction:rollback");
        throw error;
      }
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("persistent Local to private Care command", () => {
  it("keeps receipt identity stable across token refresh, feature order and equivalent normalized terms", () => {
    const first = localCareV2CommandIdentity(actor.id, input);
    const refreshed = localCareRequestV2Schema.parse({
      ...input,
      source: {
        ...input.source,
        reviewToken: createLocalReviewToken(
          facts,
          new Date(NOW.getTime() + 60_000),
        ),
      },
      suburb: " MOUNT_DRUITT ",
      searchCriteria: {
        serviceType: "Community Access",
        accessFeatures: ["Accessible Toilet", "STEP FREE", "step_free"],
        communicationCapabilities: ["auslan", "aac"],
      },
    });
    expect(refreshed.source.reviewToken).not.toBe(input.source.reviewToken);
    expect(localCareV2CommandIdentity(actor.id, refreshed)).toEqual(first);
    expect(
      localCareV2CommandIdentity("another-participant", input).requestId,
    ).not.toBe(first.requestId);
  });
  it("uses Core to create an unassigned private draft with a v2 snapshot and atomic audit", async () => {
    const result = await createLocalCareRequestV2(actor, input);
    expect(result).toEqual({
      request: { id: getSaved().id, status: "draft" },
      created: true,
    });
    expect(coreCreate).toHaveBeenCalledWith(
      {
        participantId: actor.id,
        createdById: actor.id,
        requestType: input.requestType,
        title: input.title,
        description: input.description,
        suburb: "mount druitt",
        state: "NSW",
        shareAccessibility: false,
        linkedTransportRequired: false,
      },
      expect.objectContaining({
        tx,
        requestId: result.request.id,
        intakeMetadata: expect.objectContaining({
          source: "mapable_local",
          version: 2,
          requestHash: localCareV2CommandIdentity(actor.id, input).requestHash,
          eligibilityCheckedAt: NOW.toISOString(),
          searchCriteria: input.searchCriteria,
          publication: facts,
          offering: expect.objectContaining({
            id: "offering-one",
            availability: "unknown",
            matchedCoverage: offering.matchedCoverage,
          }),
        }),
      }),
    );
    expect(getSaved()).toMatchObject({
      participantId: actor.id,
      createdById: actor.id,
      status: "draft",
      assignedOrganisationId: null,
      bookingId: null,
      careBooking: null,
      shareAccessibility: false,
      linkedTransportRequired: false,
    });
    expect(mocks.create.mock.calls[0][0].data).not.toHaveProperty(
      "assignedOrganisationId",
    );
    expect(getSaved().accessRequirementsSummary).toBeUndefined();
    expect(JSON.stringify(getSaved().intakeMetadata)).not.toContain(
      input.source.reviewToken,
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: result.request.id,
        participantId: actor.id,
        action: "care_request.created",
        tx,
      }),
    );
    expect(mocks.consent).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.calendar).not.toHaveBeenCalled();
  });
  it("takes authority and catalogue locks before fresh eligibility evaluation", async () => {
    const afterWait = new Date(NOW.getTime() + 90_000);
    afterEvidenceLock = () => vi.setSystemTime(afterWait);
    await createLocalCareRequestV2(actor, input);
    expect(events).toEqual([
      "transaction:start",
      "receipt:read",
      "lock:timeout",
      "lock:organisation",
      "lock:actor",
      "lock:roles",
      "lock:offering",
      "lock:entry",
      "lock:grant",
      "lock:coverage",
      "lock:assertions",
      "lock:evidence",
      "catalogue:revalidate",
      "care:create",
      "care:audit",
      "transaction:commit",
    ]);
    expect(mocks.eligible).toHaveBeenCalledWith(criteria(input), tx);
    for (const [statement] of mocks.queryRaw.mock.calls) {
      expect((statement as Prisma.Sql).sql).toMatch(/FOR UPDATE/);
    }
    expect(getSaved().intakeMetadata.eligibilityCheckedAt).toBe(
      afterWait.toISOString(),
    );
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 15_000,
      maxWait: 5_000,
    });
  });
  it("rejects a genuinely signed token that expires during lock waits", async () => {
    afterEvidenceLock = () =>
      vi.setSystemTime(new Date(NOW.getTime() + 16 * 60_000));
    await expect(createLocalCareRequestV2(actor, input)).rejects.toMatchObject({
      code: "REVIEW_REFRESH_REQUIRED",
      status: 409,
    });
    expect(events).toContain("lock:evidence");
    expect(mocks.eligible).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(records.size).toBe(0);
  });
  it("replays an owned receipt after token expiry and publication withdrawal", async () => {
    const first = await createLocalCareRequestV2(actor, input);
    vi.setSystemTime(new Date(NOW.getTime() + 24 * 60 * 60_000));
    mocks.eligible.mockClear();
    mocks.queryRaw.mockClear();
    mocks.eligible.mockResolvedValue(null);
    expect(await createLocalCareRequestV2(actor, input)).toEqual({
      request: first.request,
      created: false,
    });
    expect(mocks.eligible).not.toHaveBeenCalled();
    expect(mocks.queryRaw).not.toHaveBeenCalled();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });
  it.each([
    {
      name: "requirements",
      change: (c: LocalCareRequestV2) => ({
        ...c,
        searchCriteria: { ...c.searchCriteria, accessFeatures: [] },
      }),
    },
    {
      name: "coverage",
      change: (c: LocalCareRequestV2) => ({
        ...c,
        source: { ...c.source, coverageId: "another-setting" },
      }),
    },
    {
      name: "revision",
      change: (c: LocalCareRequestV2) => ({
        ...c,
        source: { ...c.source, revisionId: "another-revision" },
      }),
    },
    {
      name: "publication version",
      change: (c: LocalCareRequestV2) => ({
        ...c,
        source: { ...c.source, publicationVersion: 5 },
      }),
    },
    {
      name: "public content",
      change: (c: LocalCareRequestV2) => ({
        ...c,
        source: { ...c.source, publicContentHash: "c".repeat(64) },
      }),
    },
    {
      name: "narrative",
      change: (c: LocalCareRequestV2) => ({
        ...c,
        description: "A separate requested arrangement.",
      }),
    },
    {
      name: "delivery mode",
      change: (c: LocalCareRequestV2) => ({
        ...c,
        deliveryMode: "REMOTE" as const,
      }),
    },
  ])(
    "rejects changed $name under the same committed save reference",
    async ({ change }) => {
      await createLocalCareRequestV2(actor, input);
      await expect(
        createLocalCareRequestV2(actor, change(input)),
      ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT", status: 409 });
      expect(mocks.create).toHaveBeenCalledTimes(1);
    },
  );
  it("rejects changed mandatory criteria against an unchanged token before a receipt exists", async () => {
    await expect(
      createLocalCareRequestV2(actor, {
        ...input,
        searchCriteria: {
          ...input.searchCriteria,
          communicationCapabilities: [],
        },
      }),
    ).rejects.toMatchObject({ code: "REVIEW_REFRESH_REQUIRED" });
    expect(mocks.eligible).toHaveBeenCalledTimes(1);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("rejects a source identity differing from its signed review before taking locks", async () => {
    await expect(
      createLocalCareRequestV2(actor, {
        ...input,
        source: { ...input.source, offeringId: "another-offering" },
      }),
    ).rejects.toMatchObject({ code: "REVIEW_REFRESH_REQUIRED" });
    expect(mocks.queryRaw).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it.each([
    { name: "missing current listing", current: () => null },
    {
      name: "changed evidence",
      current: () => ({
        ...match(),
        reviewFacts: { ...facts, coverageEvidenceDigest: "d".repeat(64) },
      }),
    },
    {
      name: "changed provider permission",
      current: () => ({
        ...match(),
        reviewFacts: { ...facts, grantVersion: 2 },
      }),
    },
    {
      name: "changed operator decision",
      current: () => ({
        ...match(),
        reviewFacts: { ...facts, decisionId: "another-decision" },
      }),
    },
  ])(
    "does not create Care after revalidation finds $name",
    async ({ current }) => {
      mocks.eligible.mockImplementationOnce(async () => current());
      await expect(
        createLocalCareRequestV2(actor, input),
      ).rejects.toMatchObject({ code: "REVIEW_REFRESH_REQUIRED", status: 409 });
      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.audit).not.toHaveBeenCalled();
      expect(records.size).toBe(0);
    },
  );
  it("rejects a tampered signature before catalogue locks or Care writes", async () => {
    const [payload, signature] = input.source.reviewToken.split(".");
    const altered = `${payload}.${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
    await expect(
      createLocalCareRequestV2(actor, {
        ...input,
        source: { ...input.source, reviewToken: altered },
      }),
    ).rejects.toMatchObject({ code: "REVIEW_REFRESH_REQUIRED" });
    expect(mocks.queryRaw).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it.each([
    { participantId: "another-participant" },
    { actorId: "another-user" },
    { createdById: "another-user" },
    { assignedOrganisationId: "provider-org" },
    { shareAccessibility: true },
    { linkedTransportRequired: true },
    { reviewed: false },
  ])(
    "rejects client actor, handoff or disclosure authority: %j",
    async (extra) => {
      await expect(
        createLocalCareRequestV2(actor, { ...input, ...extra }),
      ).rejects.toMatchObject({ name: "ZodError" });
      expect(mocks.transaction).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
    },
  );
  it("rejects actor authority nested inside the source", async () => {
    await expect(
      createLocalCareRequestV2(actor, {
        ...input,
        source: { ...input.source, participantId: "another-participant" },
      }),
    ).rejects.toMatchObject({ name: "ZodError" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("allows another primary role while the current participant role remains", async () => {
    lockedUser = { id: actor.id, primaryRole: "provider_admin" };
    lockedRoles = ["provider_admin", "participant"];
    await expect(
      createLocalCareRequestV2(
        { ...actor, primaryRole: "provider_admin" },
        input,
      ),
    ).resolves.toMatchObject({ created: true });
    expect(getSaved().participantId).toBe(actor.id);
  });
  it("denies stale session authority after the participant role is removed", async () => {
    lockedUser = { id: actor.id, primaryRole: "provider_admin" };
    lockedRoles = ["provider_admin"];
    await expect(createLocalCareRequestV2(actor, input)).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
    expect(mocks.eligible).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("denies a provider-only caller before beginning a transaction", async () => {
    await expect(
      createLocalCareRequestV2(
        {
          id: actor.id,
          primaryRole: "provider_admin",
          roles: ["provider_admin"],
        },
        input,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it.each([
    { status: "submitted" },
    { assignedOrganisationId: "provider-one" },
    { bookingId: "booking-one" },
    { careBooking: { id: "care-booking-one" } },
    { shareAccessibility: true },
  ])(
    "does not replay a progressed or disclosed record as private: %j",
    async (change) => {
      const first = await createLocalCareRequestV2(actor, input);
      Object.assign(getSaved(), change);
      await expect(
        createLocalCareRequestV2(actor, input),
      ).rejects.toMatchObject({
        code: "REQUEST_ALREADY_PROGRESSING",
        status: 409,
        existingRequestId: first.request.id,
      });
      expect(mocks.create).toHaveBeenCalledTimes(1);
    },
  );
  it("never replays a record owned by another participant", async () => {
    await createLocalCareRequestV2(actor, input);
    getSaved().participantId = "another-participant";
    await expect(createLocalCareRequestV2(actor, input)).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
  it("does not reinterpret a v1 receipt as v2", async () => {
    await createLocalCareRequestV2(actor, input);
    getSaved().intakeMetadata.version = 1;
    await expect(createLocalCareRequestV2(actor, input)).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
  });
  it("rolls back the draft when canonical Care audit persistence fails", async () => {
    mocks.audit.mockRejectedValueOnce(new Error("SYNTHETIC_AUDIT_FAILURE"));
    await expect(createLocalCareRequestV2(actor, input)).rejects.toThrow(
      "SYNTHETIC_AUDIT_FAILURE",
    );
    expect(records.size).toBe(0);
    expect(events.at(-1)).toBe("transaction:rollback");
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.calendar).not.toHaveBeenCalled();
  });
  it("honours the save flag before replay without deleting the owner record", async () => {
    await createLocalCareRequestV2(actor, input);
    vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "false");
    await expect(createLocalCareRequestV2(actor, input)).rejects.toMatchObject({
      code: "LOCAL_REQUESTS_DISABLED",
      status: 503,
    });
    expect(records.size).toBe(1);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
});
