import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { localSearchV2Schema } from "@/lib/local/catalogue-contracts";
import {
  getPersistentLocalOfferingForRequest,
  searchPersistentLocalOfferings,
  type LocalCatalogueQueryDatabase,
} from "@/lib/local/catalogue-query";
import {
  verifyLocalCursor,
  verifyLocalReviewToken,
} from "@/lib/local/catalogue-tokens";

const now = new Date("2026-12-14T00:00:00.000Z");
const query = localSearchV2Schema.parse({
  catalogueVersion: 2,
  suburb: "Mount Druitt",
  state: "NSW",
  accessFeatures: ["step free"],
  communicationCapabilities: ["aac"],
  limit: 1,
});
const key = Buffer.alloc(32, 43).toString("base64");

function eligibleRow(id: string) {
  return {
    offeringId: id,
    organisationId: "org-1",
    entryVersion: 3,
    _internalDecisionId: "decision-1",
    _internalGrantId: "grant-1",
    _internalGrantVersion: 1,
    publicationRevisionId: "revision-1",
    publicContentHash: "a".repeat(64),
    organisationName: "Synthetic provider",
    title: "Synthetic support",
    description: "Public approved text",
    serviceTypeLabel: "Community access",
    serviceTypeKey: "community access",
    coverageId: "coverage-1",
    coverageVersion: 1,
    coverageKey: "site-1",
    scopeLabel: "Reviewed site one",
    suburbKey: "mount druitt",
    declaredState: "NSW",
    deliveryMode: "AT_PROVIDER",
    coverageAssertedAt: "2026-12-01T00:00:00+00:00",
    coverageExpiresAt: "2027-01-01T00:00:00+00:00",
    hasOtherMatchingCoverage: false,
    checkedAt: now,
    featureClaims: [
      ["ACCESS", "step free"],
      ["COMMUNICATION", "aac"],
    ].map(([kind, featureKey], index) => ({
      assertionId: `claim-${index}`,
      assertionVersion: 1,
      expectedEvidenceVersion: null,
      sourceEvidenceVersion: null,
      kind,
      featureKey,
      label: featureKey,
      declaredValue: "SUPPORTED",
      basis: "PROVIDER_DECLARED",
      status: "current",
      assertedAt: "2026-12-01T00:00:00+00:00",
      declaredExpiresAt: "2027-01-01T00:00:00+00:00",
      effectiveExpiresAt: "2027-01-01T00:00:00+00:00",
      satisfiesRequiredFilter: true,
    })),
    authorityReceipt: { private: "must not leave the server" },
    contactEmail: "private@example.invalid",
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv("MAPABLE_LOCAL_CATALOGUE_MODE", "persistent");
  vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
  vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "true");
  vi.stubEnv("MAPABLE_LOCAL_TOKEN_KEYS", JSON.stringify({ current: key }));
  vi.stubEnv("MAPABLE_LOCAL_TOKEN_ACTIVE_KEY_ID", "current");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function database(results: unknown[]) {
  const queryRaw = vi.fn().mockResolvedValue([{ checkedAt: now, results }]);
  return {
    db: { $queryRaw: queryRaw } as unknown as LocalCatalogueQueryDatabase,
    queryRaw,
  };
}

describe("persistent Local result adapter", () => {
  it("returns only the page and binds next cursor to last returned eligible offering", async () => {
    const { db, queryRaw } = database([
      eligibleRow("offering-1"),
      eligibleRow("offering-2"),
    ]);
    const result = await searchPersistentLocalOfferings(query, db);
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(result.results.map((row) => row.offeringId)).toEqual(["offering-1"]);
    expect(result.hasMore).toBe(true);
    expect(
      verifyLocalCursor(result.nextCursor!, query, now).lastOfferingId,
    ).toBe("offering-1");
    expect(result.requestsEnabled).toBe(true);
  });

  it("projects an allowlisted DTO and keeps honest availability and scoped features", async () => {
    const { db } = database([eligibleRow("offering-1")]);
    const result = await searchPersistentLocalOfferings(query, db);
    expect(result.results[0]).toMatchObject({
      availability: "unknown",
      action: "review_private_care_draft",
      matchedCoverage: {
        coverageId: "coverage-1",
        scopeLabel: "Reviewed site one",
        locality: { suburb: "mount druitt", state: "NSW" },
      },
    });
    expect(result.results[0]?.matchedCoverage.features).toHaveLength(2);
    expect(JSON.stringify(result)).not.toContain("private@example.invalid");
    expect(JSON.stringify(result)).not.toContain("authorityReceipt");
    expect(JSON.stringify(result)).not.toContain("assertionId");
    expect(JSON.stringify(result)).not.toContain("_internal");
  });

  it("includes current database time for empty results", async () => {
    const { db } = database([]);
    expect(await searchPersistentLocalOfferings(query, db)).toEqual({
      catalogueVersion: 2,
      results: [],
      nextCursor: null,
      hasMore: false,
      requestsEnabled: true,
      checkedAt: now.toISOString(),
    });
  });

  it("rejects an invalid cursor before touching the database", async () => {
    const { db, queryRaw } = database([]);
    await expect(
      searchPersistentLocalOfferings(
        { ...query, cursor: "invalid-cursor-token" },
        db,
      ),
    ).rejects.toThrow("INVALID_LOCAL_CURSOR");
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("does not fall back to the allowlist when persistent configuration or data is unavailable", async () => {
    const { db, queryRaw } = database([]);
    vi.stubEnv("MAPABLE_LOCAL_PUBLIC_OFFERING_IDS", "public-pilot-offering");
    vi.stubEnv("MAPABLE_LOCAL_TOKEN_KEYS", "");
    await expect(searchPersistentLocalOfferings(query, db)).rejects.toThrow(
      "LOCAL_CATALOGUE_TOKEN_CONFIGURATION",
    );
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("fails closed on malformed database result shapes instead of weakening schema", async () => {
    const { db } = database([
      { ...eligibleRow("offering-1"), declaredState: "ZZ" },
    ]);
    await expect(searchPersistentLocalOfferings(query, db)).rejects.toThrow();
  });

  it("revalidates the exact selected coverage and returns facts comparable with its signed review", async () => {
    const { db, queryRaw } = database([eligibleRow("offering-1")]);
    const found = (await searchPersistentLocalOfferings(query, db)).results[0]!;
    const reviewed = verifyLocalReviewToken(found.reviewToken, now);
    const match = await getPersistentLocalOfferingForRequest(
      {
        offeringId: found.offeringId,
        coverageId: found.matchedCoverage.coverageId,
        reviewKeyId: reviewed.keyId,
        suburb: query.suburb,
        state: query.state,
        accessFeatures: query.accessFeatures,
        communicationCapabilities: query.communicationCapabilities,
      },
      db,
    );
    expect(match?.reviewFacts).toMatchObject({
      offeringId: reviewed.offeringId,
      revisionId: reviewed.revisionId,
      criteriaHash: reviewed.criteriaHash,
      coverageEvidenceDigest: reviewed.coverageEvidenceDigest,
    });
    expect(match?.eligibilityCheckedAt).toEqual(now);
    const sql = queryRaw.mock.calls[1]?.[0];
    expect(sql.values).toContain("coverage-1");
    expect(sql.values).toContain("offering-1");
  });

  it("retains review fingerprint comparability across signing key rotation", async () => {
    const { db } = database([eligibleRow("offering-1")]);
    const found = (await searchPersistentLocalOfferings(query, db)).results[0]!;
    const reviewed = verifyLocalReviewToken(found.reviewToken, now);
    vi.stubEnv(
      "MAPABLE_LOCAL_TOKEN_KEYS",
      JSON.stringify({
        current: key,
        next: Buffer.alloc(32, 77).toString("base64"),
      }),
    );
    vi.stubEnv("MAPABLE_LOCAL_TOKEN_ACTIVE_KEY_ID", "next");
    const match = await getPersistentLocalOfferingForRequest(
      {
        offeringId: found.offeringId,
        coverageId: "coverage-1",
        reviewKeyId: reviewed.keyId,
        suburb: query.suburb,
        state: query.state,
        accessFeatures: query.accessFeatures,
        communicationCapabilities: query.communicationCapabilities,
      },
      db,
    );
    expect(match?.reviewFacts.criteriaHash).toBe(reviewed.criteriaHash);
    expect(match?.reviewFacts.coverageEvidenceDigest).toBe(
      reviewed.coverageEvidenceDigest,
    );
    expect(verifyLocalReviewToken(match!.offering.reviewToken, now).keyId).toBe(
      "next",
    );
  });

  it("returns no selectable source after a concurrent withdrawal removes eligibility", async () => {
    const { db } = database([]);
    expect(
      await getPersistentLocalOfferingForRequest(
        {
          offeringId: "offering-1",
          coverageId: "coverage-1",
          suburb: query.suburb,
          state: query.state,
          accessFeatures: query.accessFeatures,
          communicationCapabilities: query.communicationCapabilities,
        },
        db,
      ),
    ).toBeNull();
  });
});
