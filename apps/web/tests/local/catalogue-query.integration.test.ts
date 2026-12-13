/** Real PostgreSQL acceptance tests. Only an explicitly approved synthetic database
 * is eligible; there is deliberately no DATABASE_URL fallback. Fixtures roll back. */
import { randomUUID } from "node:crypto";

import { PrismaClient, type Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  LOCAL_CATALOGUE_POLICY_VERSION,
  localSearchV2Schema,
} from "@/lib/local/catalogue-contracts";
import {
  buildLocalCatalogueQuery,
  searchPersistentLocalOfferings,
} from "@/lib/local/catalogue-query";

const enabled = process.env.MAPABLE_LOCAL_SYNTHETIC_TESTS === "true";
const integration = enabled ? describe : describe.skip;
let db: PrismaClient;
const rollback = new Error("ROLLBACK_OWNED_SYNTHETIC_FIXTURES");

async function inFixture(run: (tx: Prisma.TransactionClient) => Promise<void>) {
  try {
    await db.$transaction(
      async (tx) => {
        await run(tx);
        throw rollback;
      },
      { timeout: 180000, maxWait: 20000 },
    );
  } catch (error) {
    if (error !== rollback) throw error;
  }
}

type SeedOptions = {
  count?: number;
  features?: (
    index: number,
    site: number,
  ) => Array<["ACCESS" | "COMMUNICATION", string]>;
  sites?: number;
  expiredCoverage?: boolean;
  unknownFeatures?: boolean;
  reviewedEvidence?: boolean;
  evidenceExpiry?: "missing" | "expired" | "infinite";
  evidencePurpose?: string;
  negativeFeatures?: boolean;
  expiredPermission?: boolean;
};

async function seed(tx: Prisma.TransactionClient, options: SeedOptions = {}) {
  const prefix = `synthetic-${randomUUID().replace(/-/g, "")}`;
  const actorId = `${prefix}-actor`;
  const organisationId = `${prefix}-org`;
  const at = new Date();
  const assertedAt = new Date(at.getTime() - 86400000);
  const expiresAt = new Date(at.getTime() + 7 * 86400000);
  const coverageExpiresAt = options.expiredCoverage
    ? new Date(at.getTime() - 1)
    : expiresAt;
  const permissionUntil = options.expiredPermission
    ? new Date(at.getTime() - 1)
    : new Date(at.getTime() + 30 * 86400000);
  const hash = "a".repeat(64);
  const count = options.count ?? 1;
  const indices = Array.from({ length: count }, (_, index) => index);
  const id = (index: number, suffix: string) =>
    `${prefix}-${String(index).padStart(6, "0")}-${suffix}`;
  const receipt = {
    version: 1,
    actorUserId: actorId,
    organisationId,
    capability: "catalogue:grant-publication:org",
    synthetic: true,
  };
  await tx.user.create({
    data: {
      id: actorId,
      name: "Synthetic catalogue reviewer",
      email: `${prefix}@example.invalid`,
      passwordHash: "synthetic-not-a-login",
      primaryRole: "mapable_admin",
    },
  });
  await tx.organisation.create({
    data: {
      id: organisationId,
      name: "Synthetic provider",
      organisationType: "care_provider",
      status: "active",
      verificationStatus: "verified",
    },
  });
  await tx.providerServiceOffering.createMany({
    data: indices.map((index) => ({
      id: id(index, "offering"),
      organisationId,
      serviceType: prefix,
      title: "Synthetic service",
      description: "Synthetic test fixture only",
      status: "active",
      updatedAt: at,
    })),
  });
  await tx.localCatalogueEntry.createMany({
    data: indices.map((index) => ({
      offeringId: id(index, "offering"),
      organisationId,
      status: "UNPUBLISHED",
      version: 0,
    })),
  });
  await tx.localOfferingRevision.createMany({
    data: indices.map((index) => ({
      id: id(index, "revision"),
      offeringId: id(index, "offering"),
      organisationId,
      revisionNumber: 1,
      sourceDraftVersion: 1,
      organisationName: "Synthetic provider",
      title: "Synthetic service",
      description: "Synthetic test fixture only",
      serviceTypeLabel: prefix,
      serviceTypeKey: prefix,
      publicContentHash: hash,
      sourceOfferingUpdatedAt: at,
      submittedById: actorId,
      submittedAt: assertedAt,
    })),
  });
  const coverages = indices.flatMap((index) =>
    Array.from({ length: options.sites ?? 1 }, (_, site) => ({
      id: id(index, `coverage-${site}`),
      revisionId: id(index, "revision"),
      offeringId: id(index, "offering"),
      organisationId,
      coverageKey: `site-${site}`,
      suburbKey: "mount druitt",
      stateCode: "NSW",
      sourceLabel: "Mount Druitt, NSW",
      scopeLabel: `Synthetic site ${site}`,
      deliveryMode: "AT_PROVIDER" as const,
      assertedAt,
      validFrom: assertedAt,
      expiresAt: coverageExpiresAt,
      index,
      site,
    })),
  );
  await tx.localCoverage.createMany({
    data: coverages.map(
      ({ index: _index, site: _site, ...coverage }) => coverage,
    ),
  });
  if (options.reviewedEvidence) {
    await tx.providerCapabilityEvidence.createMany({
      data: indices.map((index) => ({
        id: id(index, "evidence"),
        organisationId,
        serviceType: prefix,
        geography: "Mount Druitt, NSW",
        capability: "Synthetic scoped access",
        source: "Synthetic evidence",
        verificationStatus: "verified",
        permittedPurposes: [
          options.evidencePurpose ?? "mapable_local_public_catalogue",
        ],
        effectiveAt: assertedAt,
        expiresAt:
          options.evidenceExpiry === "missing"
            ? null
            : options.evidenceExpiry === "expired"
              ? new Date(at.getTime() - 1)
              : expiresAt,
        updatedAt: at,
      })),
    });
  }
  if (options.reviewedEvidence && options.evidenceExpiry === "infinite") {
    await tx.$executeRaw`UPDATE provider_capability_evidence
      SET "expiresAt" = 'infinity'::timestamp WHERE "organisationId" = ${organisationId}`;
  }
  const expectedEvidenceVersion = options.evidenceExpiry === "infinite" ? 2 : 1;
  const features = coverages.flatMap((coverage) => {
    const features = options.features?.(coverage.index, coverage.site) ?? [
      ["ACCESS", "step free"],
      ["COMMUNICATION", "aac"],
    ];
    return features.map(([kind, featureKey], featureIndex) => ({
      id: id(coverage.index, `claim-${coverage.site}-${featureIndex}`),
      coverageId: coverage.id,
      organisationId,
      kind: kind as "ACCESS" | "COMMUNICATION",
      featureKey,
      label: featureKey,
      value: options.unknownFeatures
        ? ("UNKNOWN" as const)
        : options.negativeFeatures
          ? ("NOT_SUPPORTED" as const)
          : ("SUPPORTED" as const),
      basis: options.reviewedEvidence
        ? ("EVIDENCE_REVIEWED" as const)
        : ("PROVIDER_DECLARED" as const),
      assertedAt: options.unknownFeatures ? null : assertedAt,
      validFrom: options.unknownFeatures ? null : assertedAt,
      expiresAt: options.unknownFeatures ? null : expiresAt,
      sourceEvidenceId: options.reviewedEvidence
        ? id(coverage.index, "evidence")
        : null,
      expectedEvidenceVersion: options.reviewedEvidence
        ? expectedEvidenceVersion
        : null,
      evidenceScopeReviewerId: options.reviewedEvidence ? actorId : null,
      evidenceScopeReviewedAt: options.reviewedEvidence ? assertedAt : null,
      ...(options.reviewedEvidence
        ? {
            evidenceScopeReceipt: {
              version: 1,
              scopeApproved: true,
              policyVersion: LOCAL_CATALOGUE_POLICY_VERSION,
              organisationId,
              offeringId: coverage.offeringId,
              revisionId: coverage.revisionId,
              coverageId: coverage.id,
              serviceTypeKey: prefix,
              sourceServiceTypeKey: prefix,
              featureKind: kind,
              featureKey,
              sourceEvidenceId: id(coverage.index, "evidence"),
              sourceEvidenceVersion: expectedEvidenceVersion,
              sourceServiceType: prefix,
              sourceVerificationStatus: "verified",
              sourceGeography: "Mount Druitt, NSW",
              permittedPurpose: "mapable_local_public_catalogue",
              reviewedById: actorId,
            },
          }
        : {}),
    }));
  });
  if (features.length)
    await tx.localFeatureAssertion.createMany({ data: features });
  await tx.localPublicationGrant.createMany({
    data: indices.map((index) => ({
      id: id(index, "grant"),
      revisionId: id(index, "revision"),
      offeringId: id(index, "offering"),
      organisationId,
      publicContentHash: hash,
      termsVersion: "synthetic-v1",
      authorisedById: actorId,
      authorityReceipt: receipt,
      authorisedAt: assertedAt,
      validFrom: assertedAt,
      validUntil: permissionUntil,
    })),
  });
  await tx.localPublicationDecision.createMany({
    data: indices.map((index) => ({
      id: id(index, "decision"),
      grantId: id(index, "grant"),
      revisionId: id(index, "revision"),
      offeringId: id(index, "offering"),
      organisationId,
      outcome: "APPROVED",
      publicContentHash: hash,
      reviewerId: actorId,
      authorityReceipt: { ...receipt, capability: "catalogue:review" },
      policyVersion: LOCAL_CATALOGUE_POLICY_VERSION,
      reason: "Synthetic test review",
      decidedAt: assertedAt,
      validUntil: permissionUntil,
    })),
  });
  // One set-based activation avoids a network round trip for each fixture row.
  await tx.$executeRaw`UPDATE local_catalogue_entries AS entry
    SET status = 'PUBLISHED', version = 1, "currentDecisionId" = decision.id
    FROM local_publication_decisions AS decision
    WHERE decision."offeringId" = entry."offeringId" AND entry."organisationId" = ${organisationId}`;
  const query = localSearchV2Schema.parse({
    catalogueVersion: 2,
    suburb: "Mount Druitt",
    state: "NSW",
    serviceType: prefix,
    accessFeatures: ["step free"],
    communicationCapabilities: ["aac"],
    limit: 50,
  });
  return {
    prefix,
    id,
    organisationId,
    actorId,
    query,
    at,
    assertedAt,
    expiresAt,
  };
}

integration("persistent catalogue PostgreSQL eligibility", () => {
  beforeAll(async () => {
    const value = process.env.MAPABLE_LOCAL_SYNTHETIC_DATABASE_URL;
    if (process.env.NODE_ENV !== "test" || !value)
      throw new Error(
        "Explicit synthetic database and test environment required",
      );
    const url = new URL(value);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      decodeURIComponent(url.pathname.slice(1)) !==
        "mapable_local_catalogue_synthetic"
    ) {
      throw new Error("Refusing non-synthetic database target");
    }
    db = new PrismaClient({ datasourceUrl: value, log: [] });
    await db.$connect();
    vi.stubEnv("MAPABLE_LOCAL_CATALOGUE_MODE", "persistent");
    vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
    vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "false");
    vi.stubEnv(
      "MAPABLE_LOCAL_TOKEN_KEYS",
      JSON.stringify({ synthetic: Buffer.alloc(32, 72).toString("base64") }),
    );
    vi.stubEnv("MAPABLE_LOCAL_TOKEN_ACTIVE_KEY_ID", "synthetic");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await db?.$disconnect();
  });

  it(
    "finds the sole eligible offering after 1,001 earlier nonmatches",
    async () =>
      inFixture(async (tx) => {
        const fixture = await seed(tx, {
          count: 1003,
          features: (index) =>
            index === 1002
              ? [
                  ["ACCESS", "step free"],
                  ["COMMUNICATION", "aac"],
                ]
              : [["ACCESS", "step free"]],
        });
        const page = await searchPersistentLocalOfferings(fixture.query, tx);
        expect(page.results.map((row) => row.offeringId)).toEqual([
          fixture.id(1002, "offering"),
        ]);
        expect(page.hasMore).toBe(false);
        expect(page.results[0]?.availability).toBe("unknown");
      }),
    180000,
  );

  it(
    "returns every eligible result once across all pages beyond 500",
    async () =>
      inFixture(async (tx) => {
        const fixture = await seed(tx, { count: 1003 });
        const ids: string[] = [];
        let cursor: string | undefined;
        do {
          const page = await searchPersistentLocalOfferings(
            { ...fixture.query, cursor },
            tx,
          );
          expect(page.results.length).toBeLessThanOrEqual(50);
          ids.push(...page.results.map((row) => row.offeringId));
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        expect(ids).toEqual(
          Array.from({ length: 1003 }, (_, index) =>
            fixture.id(index, "offering"),
          ),
        );
        expect(new Set(ids).size).toBe(1003);
      }),
    180000,
  );

  it("cannot combine access at one site with communication support at another", async () =>
    inFixture(async (tx) => {
      const fixture = await seed(tx, {
        sites: 2,
        features: (_, site) =>
          site === 0 ? [["ACCESS", "step free"]] : [["COMMUNICATION", "aac"]],
      });
      expect(
        (await searchPersistentLocalOfferings(fixture.query, tx)).results,
      ).toEqual([]);
      expect(
        (
          await searchPersistentLocalOfferings(
            { ...fixture.query, communicationCapabilities: [] },
            tx,
          )
        ).results[0]?.matchedCoverage.coverageId,
      ).toBe(fixture.id(0, "coverage-0"));
    }));

  it("reports separately qualifying scopes without unioning their features", async () =>
    inFixture(async (tx) => {
      const fixture = await seed(tx, { sites: 2 });
      const page = await searchPersistentLocalOfferings(fixture.query, tx);
      expect(page.results).toHaveLength(1);
      expect(page.results[0]?.hasOtherMatchingCoverage).toBe(true);
      expect(page.results[0]?.matchedCoverage.features).toHaveLength(2);
    }));

  it("excludes expired coverage even if its feature dates are still current", async () =>
    inFixture(async (tx) => {
      const fixture = await seed(tx, { expiredCoverage: true });
      expect(
        (await searchPersistentLocalOfferings(fixture.query, tx)).results,
      ).toEqual([]);
    }));

  it("keeps undated claims unknown and unable to meet mandatory requirements", async () =>
    inFixture(async (tx) => {
      const fixture = await seed(tx, { unknownFeatures: true });
      expect(
        (await searchPersistentLocalOfferings(fixture.query, tx)).results,
      ).toEqual([]);
      const page = await searchPersistentLocalOfferings(
        { ...fixture.query, accessFeatures: [], communicationCapabilities: [] },
        tx,
      );
      expect(
        page.results[0]?.matchedCoverage.features.every(
          (feature) => feature.status === "unknown",
        ),
      ).toBe(true);
      expect(page.results[0]?.availability).toBe("unknown");
    }));

  it.each(["missing", "expired", "infinite"] as const)(
    "never treats %s legacy source expiry as current positive evidence",
    async (evidenceExpiry) =>
      inFixture(async (tx) => {
        const fixture = await seed(tx, {
          reviewedEvidence: true,
          evidenceExpiry,
        });
        expect(
          (await searchPersistentLocalOfferings(fixture.query, tx)).results,
        ).toEqual([]);
        const page = await searchPersistentLocalOfferings(
          {
            ...fixture.query,
            accessFeatures: [],
            communicationCapabilities: [],
          },
          tx,
        );
        expect(
          page.results[0]?.matchedCoverage.features.every(
            (feature) =>
              feature.status ===
              (evidenceExpiry === "expired" ? "expired" : "unknown"),
          ),
        ).toBe(true);
      }),
  );

  it("requires the explicit public catalogue evidence purpose", async () =>
    inFixture(async (tx) => {
      const fixture = await seed(tx, {
        reviewedEvidence: true,
        evidencePurpose: "private_coordination",
      });
      expect(
        (await searchPersistentLocalOfferings(fixture.query, tx)).results,
      ).toEqual([]);
    }));

  it("labels current negative assertions without treating them as positive matches", async () =>
    inFixture(async (tx) => {
      const fixture = await seed(tx, { negativeFeatures: true });
      expect(
        (await searchPersistentLocalOfferings(fixture.query, tx)).results,
      ).toEqual([]);
      const page = await searchPersistentLocalOfferings(
        { ...fixture.query, accessFeatures: [], communicationCapabilities: [] },
        tx,
      );
      expect(
        page.results[0]?.matchedCoverage.features.every(
          (feature) =>
            feature.value === "NOT_SUPPORTED" && feature.status === "current",
        ),
      ).toBe(true);
    }));

  it("excludes expired publication permission while the provider and coverage remain active", async () =>
    inFixture(async (tx) => {
      const fixture = await seed(tx, { expiredPermission: true });
      expect(
        (await searchPersistentLocalOfferings(fixture.query, tx)).results,
      ).toEqual([]);
    }));

  it("invalidates reviewed claims after any source evidence update and prevents version forging", async () =>
    inFixture(async (tx) => {
      const fixture = await seed(tx, { reviewedEvidence: true });
      expect(
        (await searchPersistentLocalOfferings(fixture.query, tx)).results,
      ).toHaveLength(1);
      const updated = await tx.providerCapabilityEvidence.update({
        where: { id: fixture.id(0, "evidence") },
        data: {
          evidenceSummary: "Changed synthetic source",
          localEvidenceVersion: 9999,
        },
      });
      expect(updated.localEvidenceVersion).toBe(2);
      expect(
        (await searchPersistentLocalOfferings(fixture.query, tx)).results,
      ).toEqual([]);
      const page = await searchPersistentLocalOfferings(
        { ...fixture.query, accessFeatures: [], communicationCapabilities: [] },
        tx,
      );
      expect(
        page.results[0]?.matchedCoverage.features.every(
          (feature) => feature.status === "unknown",
        ),
      ).toBe(true);
    }));

  it("withdraws results on the next read and preserves mandatory filters on later pages", async () =>
    inFixture(async (tx) => {
      const fixture = await seed(tx, { count: 3 });
      const first = await searchPersistentLocalOfferings(
        { ...fixture.query, limit: 1 },
        tx,
      );
      await tx.localCatalogueEntry.update({
        where: { offeringId: fixture.id(1, "offering") },
        data: {
          status: "WITHDRAWN",
          withdrawnAt: new Date(),
          version: { increment: 1 },
        },
      });
      const next = await searchPersistentLocalOfferings(
        { ...fixture.query, limit: 1, cursor: first.nextCursor! },
        tx,
      );
      expect(next.results.map((row) => row.offeringId)).toEqual([
        fixture.id(2, "offering"),
      ]);
    }));

  it("does not infer locality state or delivery mode and remains correct in a Sydney session", async () =>
    inFixture(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'Australia/Sydney'`;
      const fixture = await seed(tx, { reviewedEvidence: true });
      expect(
        (await searchPersistentLocalOfferings(fixture.query, tx)).results,
      ).toHaveLength(1);
      expect(
        (
          await searchPersistentLocalOfferings(
            { ...fixture.query, state: "VIC" },
            tx,
          )
        ).results,
      ).toEqual([]);
      expect(
        (
          await searchPersistentLocalOfferings(
            { ...fixture.query, deliveryMode: "REMOTE" },
            tx,
          )
        ).results,
      ).toEqual([]);
      expect(
        (
          await searchPersistentLocalOfferings(
            { ...fixture.query, accessFeatures: ["unfamiliar need"] },
            tx,
          )
        ).results,
      ).toEqual([]);
    }));

  it("enforces offering/organisation lineage in PostgreSQL", async () =>
    inFixture(async (tx) => {
      const fixture = await seed(tx);
      const other = await tx.organisation.create({
        data: {
          name: "Other synthetic provider",
          organisationType: "care_provider",
        },
      });
      await expect(
        tx.localCatalogueEntry.update({
          where: { offeringId: fixture.id(0, "offering") },
          data: { organisationId: other.id },
        }),
      ).rejects.toThrow();
    }));

  it("returns database checkedAt for an empty result and exposes no private receipts", async () =>
    inFixture(async (tx) => {
      const fixture = await seed(tx);
      const result = await searchPersistentLocalOfferings(
        { ...fixture.query, accessFeatures: ["unfamiliar need"] },
        tx,
      );
      expect(Number.isFinite(Date.parse(result.checkedAt))).toBe(true);
      expect(result.results).toEqual([]);
      const publicPage = JSON.stringify(
        await searchPersistentLocalOfferings(fixture.query, tx),
      );
      expect(publicPage).not.toContain("authorityReceipt");
      expect(publicPage).not.toContain("evidenceScopeReceipt");
      expect(publicPage).not.toContain(fixture.actorId);
      const bound = buildLocalCatalogueQuery(fixture.query);
      expect(bound.text).not.toContain(fixture.prefix);
      expect(bound.values).toContain(fixture.prefix);
    }));
});
