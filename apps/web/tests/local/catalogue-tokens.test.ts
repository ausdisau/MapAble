import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  LOCAL_CATALOGUE_POLICY_VERSION,
  localSearchV2Schema,
} from "@/lib/local/catalogue-contracts";
import {
  buildLocalCriteriaHash,
  buildLocalQueryHash,
  createLocalCursor,
  createLocalReviewToken,
  getLocalCatalogueActiveKeyId,
  LocalCatalogueTokenConfigurationError,
  LocalCatalogueTokenError,
  verifyLocalCursor,
  verifyLocalReviewToken,
  type LocalReviewFacts,
} from "@/lib/local/catalogue-tokens";

const key = Buffer.alloc(32, 17).toString("base64");
const nextKey = Buffer.alloc(32, 29).toString("base64");
const now = new Date("2026-12-14T00:00:00.000Z");
const query = localSearchV2Schema.parse({
  catalogueVersion: 2,
  suburb: "Mount Druitt",
  state: "NSW",
  accessFeatures: ["step free", "quiet space"],
  communicationCapabilities: ["aac"],
  limit: 20,
});
const facts: LocalReviewFacts = {
  offeringId: "offering-1",
  revisionId: "revision-1",
  coverageId: "coverage-1",
  publicContentHash: "a".repeat(64),
  publicationVersion: 2,
  grantId: "grant-1",
  grantVersion: 1,
  decisionId: "decision-1",
  criteriaHash: "b".repeat(64),
  coverageEvidenceDigest: "c".repeat(64),
  policyVersion: LOCAL_CATALOGUE_POLICY_VERSION,
};

beforeEach(() => {
  vi.stubEnv("MAPABLE_LOCAL_TOKEN_KEYS", JSON.stringify({ current: key }));
  vi.stubEnv("MAPABLE_LOCAL_TOKEN_ACTIVE_KEY_ID", "current");
});
afterEach(() => vi.unstubAllEnvs());

describe("Local catalogue purpose-separated tokens", () => {
  it("round-trips a cursor without putting locality or support requirements in its payload", () => {
    const token = createLocalCursor(query, "offering-z", now);
    expect(verifyLocalCursor(token, query, now)).toMatchObject({
      version: 2,
      lastOfferingId: "offering-z",
      keyId: "current",
    });
    const payload = Buffer.from(token.split(".")[0]!, "base64url").toString(
      "utf8",
    );
    expect(payload).not.toContain("druitt");
    expect(payload).not.toContain("quiet");
    expect(payload).not.toContain("aac");
  });

  it("canonicalizes requirement order, underscores, case and duplicate selections", () => {
    const equivalent = localSearchV2Schema.parse({
      ...query,
      suburb: "  MOUNT   DRUITT ",
      accessFeatures: ["QUIET_SPACE", "step_free", "quiet space"],
    });
    expect(buildLocalQueryHash(equivalent)).toBe(buildLocalQueryHash(query));
    expect(() =>
      verifyLocalCursor(
        createLocalCursor(query, "offering-z", now),
        equivalent,
        now,
      ),
    ).not.toThrow();
  });

  it.each([
    { suburb: "st marys" },
    { state: "VIC" },
    { serviceType: "nursing" },
    { deliveryMode: "REMOTE" },
    { limit: 10 },
    { accessFeatures: ["step free"] },
    { communicationCapabilities: ["auslan"] },
  ])(
    "rejects reusing a cursor with different semantics or page size: %j",
    (change) => {
      const altered = localSearchV2Schema.parse({ ...query, ...change });
      expect(() =>
        verifyLocalCursor(
          createLocalCursor(query, "offering-z", now),
          altered,
          now,
        ),
      ).toThrow("INVALID_LOCAL_CURSOR");
    },
  );

  it("keeps review criteria independent of page size and cursor, but bound to coverage", () => {
    const changedPage = {
      ...query,
      limit: 50,
      cursor: "not-part-of-review-criteria",
    };
    expect(buildLocalCriteriaHash(query, "coverage-1")).toBe(
      buildLocalCriteriaHash(changedPage, "coverage-1"),
    );
    expect(buildLocalCriteriaHash(query, "coverage-1")).not.toBe(
      buildLocalCriteriaHash(query, "coverage-2"),
    );
    expect(buildLocalCriteriaHash(query, "coverage-1")).not.toBe(
      buildLocalQueryHash(query),
    );
  });

  it("accepts a retained rotation key, then rejects it when explicitly retired", () => {
    const token = createLocalCursor(query, "offering-z", now);
    const review = createLocalReviewToken(facts, now);
    vi.stubEnv(
      "MAPABLE_LOCAL_TOKEN_KEYS",
      JSON.stringify({ current: key, next: nextKey }),
    );
    vi.stubEnv("MAPABLE_LOCAL_TOKEN_ACTIVE_KEY_ID", "next");
    expect(verifyLocalCursor(token, query, now).keyId).toBe("current");
    expect(verifyLocalReviewToken(review, now).keyId).toBe("current");
    expect(buildLocalQueryHash(query, "current")).not.toBe(
      buildLocalQueryHash(query, "next"),
    );
    vi.stubEnv("MAPABLE_LOCAL_TOKEN_KEYS", JSON.stringify({ next: nextKey }));
    expect(() => verifyLocalCursor(token, query, now)).toThrow(
      "INVALID_LOCAL_CURSOR",
    );
    expect(() => verifyLocalReviewToken(review, now)).toThrow(
      "REVIEW_REFRESH_REQUIRED",
    );
  });

  it("rejects expired tokens exactly at expiry, while accepting the previous millisecond", () => {
    const token = createLocalCursor(query, "offering-z", now);
    expect(() =>
      verifyLocalCursor(token, query, new Date(now.getTime() + 899999)),
    ).not.toThrow();
    expect(() =>
      verifyLocalCursor(token, query, new Date(now.getTime() + 900000)),
    ).toThrow("INVALID_LOCAL_CURSOR");
    expect(() =>
      verifyLocalReviewToken(
        createLocalReviewToken(facts, now),
        new Date(now.getTime() + 900000),
      ),
    ).toThrow("REVIEW_REFRESH_REQUIRED");
  });

  it("rejects tokens issued in the future", () => {
    expect(() =>
      verifyLocalCursor(
        createLocalCursor(query, "offering-z", new Date(now.getTime() + 1)),
        query,
        now,
      ),
    ).toThrow(LocalCatalogueTokenError);
  });

  it("rejects changed payloads, changed signatures, extra segments and oversize tokens", () => {
    const token = createLocalCursor(query, "offering-z", now);
    const [encoded, sig] = token.split(".");
    const object = JSON.parse(
      Buffer.from(encoded!, "base64url").toString("utf8"),
    );
    object.lastOfferingId = "offering-other";
    for (const invalid of [
      `${Buffer.from(JSON.stringify(object)).toString("base64url")}.${sig}`,
      `${encoded}.${"A".repeat(43)}`,
      `${token}.extra`,
      token + "=",
      "x".repeat(4097),
    ])
      expect(() => verifyLocalCursor(invalid, query, now)).toThrow(
        "INVALID_LOCAL_CURSOR",
      );
  });

  it("never accepts review tokens as cursors or cursors as review tokens", () => {
    expect(() =>
      verifyLocalCursor(createLocalReviewToken(facts, now), query, now),
    ).toThrow("INVALID_LOCAL_CURSOR");
    expect(() =>
      verifyLocalReviewToken(createLocalCursor(query, "offering-z", now), now),
    ).toThrow("REVIEW_REFRESH_REQUIRED");
  });

  it("binds a signed review to the exact supplied immutable facts", () => {
    expect(
      verifyLocalReviewToken(createLocalReviewToken(facts, now), now),
    ).toMatchObject(facts);
  });

  it.each([
    "",
    "{}",
    "[]",
    "null",
    "not-json",
    JSON.stringify({ current: "weak" }),
    JSON.stringify({ current: Buffer.alloc(31).toString("base64") }),
    JSON.stringify({ current: key + "=" }),
    JSON.stringify({ "bad key": key }),
    JSON.stringify(
      Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`k${i}`, key])),
    ),
  ])(
    "fails closed for absent, malformed or weak key configuration",
    (configured) => {
      vi.stubEnv("MAPABLE_LOCAL_TOKEN_KEYS", configured);
      expect(() => getLocalCatalogueActiveKeyId()).toThrow(
        LocalCatalogueTokenConfigurationError,
      );
    },
  );

  it("fails closed if the active key is absent even when NEXTAUTH_SECRET is set", () => {
    vi.stubEnv("NEXTAUTH_SECRET", "a-session-secret-is-not-a-catalogue-key");
    vi.stubEnv("MAPABLE_LOCAL_TOKEN_ACTIVE_KEY_ID", "absent");
    expect(() => createLocalCursor(query, "offering-z", now)).toThrow(
      LocalCatalogueTokenConfigurationError,
    );
  });
});
