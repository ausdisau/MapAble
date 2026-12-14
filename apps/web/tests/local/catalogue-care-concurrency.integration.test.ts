/** Two independent database clients exercise the production command transactions.
 * Unique synthetic fixtures are deliberately retained until the database is
 * discarded; immutable publication history must not be deleted for test cleanup. */
import { randomUUID } from "node:crypto";

import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  localSearchV2Schema,
  type LocalCatalogueDraftContentV2,
} from "@/lib/local/catalogue-contracts";
import { buildLocalPublicationPreview } from "@/lib/local/catalogue-publication-policy";

const enabled =
  process.env.MAPABLE_LOCAL_SYNTHETIC_TESTS === "true" &&
  process.env.NODE_ENV === "test";
let first: PrismaClient;
let second: PrismaClient;
let publication: typeof import("@/lib/local/catalogue-publication-service");
let care: typeof import("@/lib/care/local-request-service");
let query: typeof import("@/lib/local/catalogue-query");

function barrier() {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { ready, release };
}

async function seed() {
  const prefix = `synthetic-race-${randomUUID()}`;
  const provider = await first.user.create({
    data: {
      name: "Synthetic provider",
      email: `${prefix}-provider@example.invalid`,
      passwordHash: "synthetic-only",
      primaryRole: "provider_admin",
    },
  });
  const operator = await first.user.create({
    data: {
      name: "Synthetic operator",
      email: `${prefix}-operator@example.invalid`,
      passwordHash: "synthetic-only",
      primaryRole: "mapable_admin",
    },
  });
  const participant = await first.user.create({
    data: {
      name: "Synthetic participant",
      email: `${prefix}-participant@example.invalid`,
      passwordHash: "synthetic-only",
      primaryRole: "participant",
    },
  });
  const organisation = await first.organisation.create({
    data: {
      name: prefix,
      organisationType: "care_provider",
      status: "active",
      verificationStatus: "verified",
    },
  });
  await first.organisationMember.create({
    data: {
      userId: provider.id,
      organisationId: organisation.id,
      role: "provider_admin",
    },
  });
  const offering = await first.providerServiceOffering.create({
    data: {
      organisationId: organisation.id,
      serviceType: prefix,
      title: "Synthetic support",
      description: "Synthetic concurrency fixture",
    },
  });
  const [{ now }] = await first.$queryRaw<
    Array<{ now: Date }>
  >`SELECT clock_timestamp() AS now`;
  const assertedAt = new Date(now.getTime() - 60000).toISOString();
  const expiresAt = new Date(now.getTime() + 86400000).toISOString();
  const evidence = await first.providerCapabilityEvidence.create({
    data: {
      organisationId: organisation.id,
      serviceType: prefix,
      geography: "Mount Druitt NSW",
      capability: "step free",
      mobilityFeatures: ["step free"],
      source: "Synthetic evidence",
      verificationStatus: "verified",
      permittedPurposes: ["mapable_local_public_catalogue"],
      effectiveAt: new Date(assertedAt),
      expiresAt: new Date(expiresAt),
    },
  });
  const content: LocalCatalogueDraftContentV2 = {
    version: 2,
    title: offering.title,
    description: offering.description,
    serviceTypeLabel: offering.serviceType,
    coverages: [
      {
        coverageKey: "home",
        suburb: "Mount Druitt",
        state: "NSW",
        sourceLabel: "Mount Druitt NSW",
        scopeLabel: "At participant location",
        deliveryMode: "AT_PARTICIPANT",
        assertedAt,
        validFrom: assertedAt,
        expiresAt,
        assertions: [
          {
            kind: "ACCESS",
            featureKey: "step free",
            label: "Step-free access",
            value: "SUPPORTED",
            basis: "EVIDENCE_REVIEWED",
            assertedAt,
            validFrom: assertedAt,
            expiresAt,
            sourceEvidenceId: evidence.id,
          },
          {
            kind: "COMMUNICATION",
            featureKey: "aac",
            label: "AAC communication",
            value: "SUPPORTED",
            basis: "PROVIDER_DECLARED",
            assertedAt,
            validFrom: assertedAt,
            expiresAt,
            sourceEvidenceId: null,
          },
        ],
      },
    ],
  };
  await publication.saveLocalCatalogueDraft(provider, {
    offeringId: offering.id,
    expectedDraftVersion: 0,
    sourceOfferingUpdatedAt: offering.updatedAt.toISOString(),
    content,
    idempotencyKey: randomUUID(),
  });
  const hash = buildLocalPublicationPreview(
    organisation.name,
    content,
    now,
  ).publicContentHash;
  const submitted = await publication.submitLocalPublication(provider, {
    offeringId: offering.id,
    expectedSourceUpdatedAt: offering.updatedAt.toISOString(),
    expectedEntryVersion: 0,
    expectedDraftVersion: 1,
    reviewedPublicContentHash: hash,
    providerAuthorised: true,
    termsVersion: "local-publication-1",
    validUntil: new Date(now.getTime() + 30 * 86400000).toISOString(),
    idempotencyKey: randomUUID(),
  });
  const assertion = await first.localFeatureAssertion.findFirstOrThrow({
    where: {
      coverage: { revisionId: submitted.revisionId },
      basis: "EVIDENCE_REVIEWED",
    },
  });
  await publication.decideLocalPublication(operator, {
    revisionId: submitted.revisionId,
    grantId: submitted.grantId,
    expectedEntryVersion: 0,
    reviewedPublicContentHash: hash,
    outcome: "APPROVED",
    reason: "Synthetic scope review",
    reviewedEvidenceAssertionIds: [assertion.id],
    idempotencyKey: randomUUID(),
  });
  const search = localSearchV2Schema.parse({
    catalogueVersion: 2,
    suburb: "Mount Druitt",
    state: "NSW",
    serviceType: prefix,
    accessFeatures: ["step free"],
    communicationCapabilities: ["aac"],
    deliveryMode: "AT_PARTICIPANT",
    limit: 20,
  });
  const results = await query.searchPersistentLocalOfferings(search, first);
  expect(results.results).toHaveLength(1);
  const selected = results.results[0];
  const input = {
    version: 2,
    source: {
      offeringId: selected.offeringId,
      revisionId: selected.publication.revisionId,
      coverageId: selected.matchedCoverage.coverageId,
      publicationVersion: selected.publication.version,
      publicContentHash: selected.publication.publicContentHash,
      reviewToken: selected.reviewToken,
    },
    suburb: search.suburb,
    state: search.state,
    searchCriteria: {
      serviceType: search.serviceType,
      accessFeatures: search.accessFeatures,
      communicationCapabilities: search.communicationCapabilities,
    },
    deliveryMode: search.deliveryMode,
    requestType: "community_access",
    title: "Synthetic private support draft",
    description: "Synthetic participant text; no provider communication.",
    reviewed: true,
    idempotencyKey: randomUUID(),
  };
  return {
    provider,
    operator,
    participant: { ...participant, roles: ["participant" as const] },
    organisation,
    offering,
    evidence,
    grantId: submitted.grantId!,
    input,
  };
}

async function waitForLockWait(blockingPid: number, expectedWaiters = 1) {
  const deadline = Date.now() + 2500;
  while (Date.now() < deadline) {
    // A second row-lock waiter can queue behind the first waiter's tuple lock,
    // not directly behind the original transaction. Observe the real transitive
    // wait graph rather than assuming every blocked PID names the root blocker.
    const [{ count }] = await second.$queryRaw<Array<{ count: number }>>`
      WITH RECURSIVE waiters AS (
        SELECT pid FROM pg_stat_activity
        WHERE ${blockingPid} = ANY(pg_blocking_pids(pid))
        UNION
        SELECT activity.pid FROM pg_stat_activity AS activity
        JOIN waiters ON waiters.pid = ANY(pg_blocking_pids(activity.pid))
      )
      SELECT count(*)::integer AS count FROM waiters
    `;
    if (count >= expectedWaiters) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(
    "The second command did not reach the expected PostgreSQL lock wait.",
  );
}

describe.skipIf(!enabled)(
  "Local Care publication ordering on synthetic PostgreSQL",
  () => {
    beforeAll(async () => {
      const value = process.env.MAPABLE_LOCAL_SYNTHETIC_DATABASE_URL;
      if (!value)
        throw new Error(
          "An explicit synthetic database is required; no DATABASE_URL fallback.",
        );
      const url = new URL(value);
      if (
        !["postgres:", "postgresql:"].includes(url.protocol) ||
        decodeURIComponent(url.pathname.slice(1)) !==
          "mapable_local_catalogue_synthetic"
      )
        throw new Error("Refusing non-synthetic database target.");
      url.searchParams.set("connection_limit", "3");
      first = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
      second = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
      vi.doMock("@/lib/prisma", () => ({ prisma: first }));
      publication = await import("@/lib/local/catalogue-publication-service");
      care = await import("@/lib/care/local-request-service");
      query = await import("@/lib/local/catalogue-query");
      vi.stubEnv("MAPABLE_LOCAL_MANAGEMENT_ENABLED", "true");
      vi.stubEnv("MAPABLE_LOCAL_CATALOGUE_MODE", "persistent");
      vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
      vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "true");
      vi.stubEnv("MAPABLE_REQUIRE_ADMIN_BREAK_GLASS", "false");
      vi.stubEnv(
        "MAPABLE_LOCAL_TOKEN_KEYS",
        JSON.stringify({ synthetic: Buffer.alloc(32, 81).toString("base64") }),
      );
      vi.stubEnv("MAPABLE_LOCAL_TOKEN_ACTIVE_KEY_ID", "synthetic");
    });
    afterAll(async () => {
      vi.unstubAllEnvs();
      vi.doUnmock("@/lib/prisma");
      await Promise.all([first?.$disconnect(), second?.$disconnect()]);
    });

    it("rechecks after a real lock wait and rejects a new save when withdrawal commits first", async () => {
      const fixture = await seed();
      const locked = barrier();
      const allowCommit = barrier();
      let blocker = 0;
      const withdrawal = second
        .$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM "Organisation" WHERE id = ${fixture.organisation.id} FOR UPDATE`;
            await tx.$queryRaw`SELECT "offeringId" FROM local_catalogue_entries WHERE "offeringId" = ${fixture.offering.id} FOR UPDATE`;
            await tx.$queryRaw`SELECT id FROM local_publication_grants WHERE id = ${fixture.grantId} FOR UPDATE`;
            const [{ pid }] = await tx.$queryRaw<
              Array<{ pid: number }>
            >`SELECT pg_backend_pid() AS pid`;
            blocker = pid;
            locked.release();
            await allowCommit.ready;
            const [{ now }] = await tx.$queryRaw<
              Array<{ now: Date }>
            >`SELECT clock_timestamp() AS now`;
            await tx.localPublicationGrant.update({
              where: { id: fixture.grantId },
              data: {
                revokedAt: now,
                revokedById: fixture.provider.id,
                revocationReason: "Synthetic revoke-first race",
                version: { increment: 1 },
              },
            });
            await tx.localCatalogueEntry.update({
              where: { offeringId: fixture.offering.id },
              data: {
                status: "WITHDRAWN",
                currentDecisionId: null,
                withdrawnAt: now,
                version: { increment: 1 },
              },
            });
          },
          { timeout: 15000 },
        )
        .then(
          () => ({ error: null as unknown }),
          (error) => {
            locked.release();
            return { error };
          },
        );
      await locked.ready;
      if (!blocker) throw (await withdrawal).error;
      const save = care
        .createLocalCareRequest(fixture.participant, fixture.input)
        .then(
          (value) => ({ ok: true as const, value }),
          (error) => ({ ok: false as const, error }),
        );
      let waitError: unknown;
      try {
        await waitForLockWait(blocker);
      } catch (error) {
        waitError = error;
      } finally {
        allowCommit.release();
      }
      const [withdrawalResult, result] = await Promise.all([withdrawal, save]);
      if (withdrawalResult.error) throw withdrawalResult.error;
      if (waitError) throw waitError;
      expect(result.ok).toBe(false);
      if (!result.ok)
        expect(result.error).toMatchObject({ code: "REVIEW_REFRESH_REQUIRED" });
      expect(
        await first.careRequest.count({
          where: { participantId: fixture.participant.id },
        }),
      ).toBe(0);
    }, 180000);

    it("commits one Care draft and audit for racing retries, then preserves the private receipt after withdrawal", async () => {
      const fixture = await seed();
      const locked = barrier();
      const allowCommit = barrier();
      let blocker = 0;
      const hold = second
        .$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM "Organisation" WHERE id = ${fixture.organisation.id} FOR UPDATE`;
            const [{ pid }] = await tx.$queryRaw<
              Array<{ pid: number }>
            >`SELECT pg_backend_pid() AS pid`;
            blocker = pid;
            locked.release();
            await allowCommit.ready;
          },
          { timeout: 15000 },
        )
        .then(
          () => ({ error: null as unknown }),
          (error) => {
            locked.release();
            return { error };
          },
        );
      await locked.ready;
      if (!blocker) throw (await hold).error;
      const saves = Promise.all([
        care.createLocalCareRequest(fixture.participant, fixture.input),
        care.createLocalCareRequest(fixture.participant, fixture.input),
      ]).then(
        (results) => ({ results, error: null as unknown }),
        (error) => ({ results: null, error }),
      );
      let waitError: unknown;
      try {
        await waitForLockWait(blocker, 2);
      } catch (error) {
        waitError = error;
      } finally {
        allowCommit.release();
      }
      const [holdResult, outcome] = await Promise.all([hold, saves]);
      if (holdResult.error) throw holdResult.error;
      if (outcome.error || !outcome.results) throw outcome.error;
      if (waitError) throw waitError;
      const results = outcome.results;
      expect(results.filter((result) => result.created)).toHaveLength(1);
      expect(results[0].request.id).toBe(results[1].request.id);
      const requestId = results[0].request.id;
      expect(
        await first.careRequest.count({
          where: { participantId: fixture.participant.id },
        }),
      ).toBe(1);
      expect(
        await first.auditEvent.count({
          where: { entityId: requestId, action: "care_request.created" },
        }),
      ).toBe(1);
      await publication.withdrawLocalPublication(fixture.provider, {
        offeringId: fixture.offering.id,
        expectedEntryVersion: 1,
        reason: "Synthetic save-first withdrawal",
        idempotencyKey: randomUUID(),
      });
      expect(
        await care.createLocalCareRequest(fixture.participant, fixture.input),
      ).toMatchObject({
        created: false,
        request: { id: requestId, status: "draft" },
      });
      const stored = await first.careRequest.findUniqueOrThrow({
        where: { id: requestId },
        include: { careBooking: true },
      });
      expect(stored).toMatchObject({
        status: "draft",
        assignedOrganisationId: null,
        bookingId: null,
        careBooking: null,
        shareAccessibility: false,
        linkedTransportRequired: false,
        participantId: fixture.participant.id,
      });
      expect(stored.intakeMetadata).toMatchObject({
        source: "mapable_local",
        version: 2,
        offering: { availability: "unknown" },
      });
      await expect(
        care.createLocalCareRequest(fixture.participant, {
          ...fixture.input,
          idempotencyKey: randomUUID(),
        }),
      ).rejects.toMatchObject({ code: "REVIEW_REFRESH_REQUIRED" });
    }, 180000);

    it("invalidates a new save after a canonical evidence update increments its bound source version", async () => {
      const fixture = await seed();
      await second.providerCapabilityEvidence.update({
        where: { id: fixture.evidence.id },
        data: { evidenceSummary: "Synthetic canonical evidence changed" },
      });
      const source = await second.providerCapabilityEvidence.findUniqueOrThrow({
        where: { id: fixture.evidence.id },
      });
      expect(source.localEvidenceVersion).toBe(2);
      await expect(
        care.createLocalCareRequest(fixture.participant, fixture.input),
      ).rejects.toMatchObject({ code: "REVIEW_REFRESH_REQUIRED" });
      expect(
        await first.careRequest.count({
          where: { participantId: fixture.participant.id },
        }),
      ).toBe(0);
    }, 180000);
  },
);
