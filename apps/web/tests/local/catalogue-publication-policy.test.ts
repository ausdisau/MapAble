import { describe, expect, it } from "vitest";

import type { LocalCatalogueDraftContentV2 } from "@/lib/local/catalogue-contracts";
import {
  buildLocalPublicationPreview,
  catalogueDigest,
  validateAssertionDates,
  validatePublicationTerm,
} from "@/lib/local/catalogue-publication-policy";

const now = new Date("2026-12-14T00:00:00.000Z");
function draft(): LocalCatalogueDraftContentV2 {
  return {
    version: 2,
    title: "Community support",
    description: "Synthetic provider declaration",
    serviceTypeLabel: "Community_Access",
    coverages: [
      {
        coverageKey: "site-a",
        suburb: "Mount Druitt",
        state: "NSW",
        sourceLabel: "Mount Druitt NSW",
        scopeLabel: "At participant location",
        deliveryMode: "AT_PARTICIPANT",
        assertedAt: "2026-12-09T00:00:00.000Z",
        validFrom: "2026-12-09T00:00:00.000Z",
        expiresAt: "2027-01-10T00:00:00.000Z",
        assertions: [
          {
            kind: "ACCESS",
            featureKey: "Step_Free",
            label: "Step-free access",
            value: "SUPPORTED",
            basis: "PROVIDER_DECLARED",
            assertedAt: "2026-12-09T00:00:00.000Z",
            validFrom: "2026-12-09T00:00:00.000Z",
            expiresAt: "2027-01-10T00:00:00.000Z",
            sourceEvidenceId: null,
          },
        ],
      },
    ],
  };
}

describe("Local publication review projection", () => {
  it("permits ordinary paragraphs in descriptions while keeping labels on one line", () => {
    const content = draft();
    content.description =
      "Support at home.\n\nWe can discuss communication preferences.";
    expect(buildLocalPublicationPreview("Supplier", content, now).valid).toBe(
      true,
    );
    content.title = "Title\nwith a control line";
    expect(buildLocalPublicationPreview("Supplier", content, now).valid).toBe(
      false,
    );
  });
  it("normalises exact locality and feature keys without merging delivery scopes", () => {
    const content = draft();
    content.coverages.push({
      ...content.coverages[0],
      coverageKey: "site-b",
      scopeLabel: "Second distinct site",
      assertions: [],
    });
    const result = buildLocalPublicationPreview(
      "Synthetic supplier",
      content,
      now,
    );
    expect(result.valid).toBe(true);
    expect(result.content.coverages[0]).toMatchObject({
      suburb: "mount druitt",
      assertions: [{ featureKey: "step free" }],
    });
    expect(result.content.coverages[1].assertions).toEqual([]);
    expect(content.coverages[0].suburb).toBe("Mount Druitt");
  });

  it("binds the current organisation display name in the provider-reviewed hash", () => {
    const first = buildLocalPublicationPreview("First name", draft(), now);
    const renamed = buildLocalPublicationPreview("Changed name", draft(), now);
    expect(first.publicContentHash).not.toBe(renamed.publicContentHash);
  });

  it("does not turn incomplete saved work into a public declaration or invent dates", () => {
    const content = draft();
    content.title = "";
    content.coverages[0].assertedAt = null;
    content.coverages[0].assertions[0].expiresAt = null;
    const result = buildLocalPublicationPreview(
      "Synthetic supplier",
      content,
      now,
    );
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBe(3);
    expect(result.content.coverages[0].assertedAt).toBeNull();
    expect(result.content.coverages[0].assertions[0].expiresAt).toBeNull();
  });

  it("rejects duplicate normalized feature keys within one scope", () => {
    const content = draft();
    content.coverages[0].assertions.push({
      ...content.coverages[0].assertions[0],
      featureKey: "step free",
    });
    expect(
      buildLocalPublicationPreview("Supplier", content, now).errors,
    ).toContain("Coverage 1: the same kind of feature is repeated.");
  });

  it("cannot label a source-backed assertion as a plain provider declaration", () => {
    const content = draft();
    content.coverages[0].assertions[0].sourceEvidenceId = "evidence-a";
    expect(buildLocalPublicationPreview("Supplier", content, now).valid).toBe(
      false,
    );
  });

  it("allows unknown features without positive evidence dates", () => {
    const content = draft();
    Object.assign(content.coverages[0].assertions[0], {
      value: "UNKNOWN",
      assertedAt: null,
      validFrom: null,
      expiresAt: null,
    });
    expect(buildLocalPublicationPreview("Supplier", content, now).valid).toBe(
      true,
    );
  });

  it.each([
    { assertedAt: null, validFrom: null, expiresAt: null },
    {
      assertedAt: "2026-12-09T00:00:00.000Z",
      validFrom: "2026-12-09T00:00:00.000Z",
      expiresAt: now.toISOString(),
    },
    {
      assertedAt: "2026-12-09T00:00:00.000Z",
      validFrom: "2026-12-09T00:00:00.000Z",
      expiresAt: "2027-06-01T00:00:00.000Z",
    },
    {
      assertedAt: "2026-12-15T00:00:00.000Z",
      validFrom: "2026-12-15T00:00:00.000Z",
      expiresAt: "2027-01-01T00:00:00.000Z",
    },
    {
      assertedAt: "2026-12-09T00:00:00.000Z",
      validFrom: "2026-12-01T00:00:00.000Z",
      expiresAt: "2027-01-01T00:00:00.000Z",
    },
  ])(
    "excludes null, expired, overlong, future and inconsistent dates",
    (input) => {
      expect(validateAssertionDates(input, now)).toBe(false);
    },
  );

  it("accepts finite permission for at most 365 days", () => {
    expect(
      validatePublicationTerm("2027-12-14T00:00:00.000Z", now).toISOString(),
    ).toBe("2027-12-14T00:00:00.000Z");
    expect(() =>
      validatePublicationTerm("2027-12-14T00:00:00.001Z", now),
    ).toThrow("within 365 days");
    expect(() => validatePublicationTerm(now.toISOString(), now)).toThrow(
      "future",
    );
  });

  it.each([
    ["2027-03-01T00:00:00.000Z", "2028-02-29T00:00:00.000Z"],
    ["2028-02-29T00:00:00.000Z", "2029-02-28T00:00:00.000Z"],
  ])(
    "uses the same 8760-hour limit as PostgreSQL across leap years from %s",
    (start, maximum) => {
      const checkedAt = new Date(start);
      expect(validatePublicationTerm(maximum, checkedAt).toISOString()).toBe(
        maximum,
      );
      expect(() =>
        validatePublicationTerm(
          new Date(Date.parse(maximum) + 1).toISOString(),
          checkedAt,
        ),
      ).toThrow("within 365 days");
      const calendarYearLater = new Date(start);
      calendarYearLater.setUTCFullYear(calendarYearLater.getUTCFullYear() + 1);
      expect(() =>
        validatePublicationTerm(calendarYearLater.toISOString(), checkedAt),
      ).toThrow("within 365 days");
    },
  );

  it("canonicalises object keys while preserving meaningful list order", () => {
    expect(catalogueDigest({ b: 2, a: 1 })).toBe(
      catalogueDigest({ a: 1, b: 2 }),
    );
    expect(catalogueDigest(["site-a", "site-b"])).not.toBe(
      catalogueDigest(["site-b", "site-a"]),
    );
  });
});
