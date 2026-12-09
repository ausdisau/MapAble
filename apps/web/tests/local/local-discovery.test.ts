import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    providerServiceOffering: { findMany: vi.fn() },
  },
}));

import { getLocalConfig } from "@/lib/config/local";
import {
  localOfferingSchema,
  localSearchCriteriaSchema,
  localSearchQuerySchema,
  localSearchResponseSchema,
  parseLocalSearchParams,
} from "@/lib/local/contracts";
import {
  getLocalOfferingForRequest,
  offeringCoversLocality,
  searchLocalOfferings,
  type LocalDiscoveryDatabase,
} from "@/lib/local/discovery-service";
import { prisma } from "@/lib/prisma";

function offering(id = "offering-1") {
  return {
    id,
    organisationId: "org-1",
    title: "Community support",
    description: "Provider-declared support for local activities.",
    serviceType: "community_support",
    serviceAreas: ["Mount Druitt, NSW"],
    deliveryModes: ["At home"],
    accessibilityFeatures: ["step_free", "accessible_toilet"],
    communicationCapabilities: ["aac", "easy_read"],
    evidenceExpiresAt: null as Date | null,
    updatedAt: new Date("2026-11-30T00:00:00.000Z"),
    organisation: { name: "Approved provider" },
  };
}

function useRows(rows: ReturnType<typeof offering>[]) {
  vi.stubEnv(
    "MAPABLE_LOCAL_PUBLIC_OFFERING_IDS",
    rows.map((row) => row.id).join(","),
  );
  vi.mocked(prisma.providerServiceOffering.findMany).mockResolvedValue(
    rows as never,
  );
}

describe("Local catalogue discovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
    vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "false");
    vi.stubEnv("MAPABLE_LOCAL_PUBLIC_OFFERING_IDS", "");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T00:00:00.000Z"));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("requires explicit publication approval and never scans an unapproved catalogue", async () => {
    const result = await searchLocalOfferings({ suburb: "Mount Druitt" });
    expect(result.results).toEqual([]);
    expect(prisma.providerServiceOffering.findMany).not.toHaveBeenCalled();
    expect(
      await getLocalOfferingForRequest({
        offeringId: "unapproved-offering",
        suburb: "Mount Druitt",
      }),
    ).toBeNull();
    expect(prisma.providerServiceOffering.findMany).not.toHaveBeenCalled();
  });

  it("requires active undeleted offerings and active verified care organisations at the database boundary", async () => {
    useRows([offering()]);
    await searchLocalOfferings({ suburb: "Mount Druitt" });
    const call = vi.mocked(prisma.providerServiceOffering.findMany).mock
      .calls[0]?.[0];
    expect(call?.where).toEqual({
      id: { in: ["offering-1"] },
      status: "active",
      deletedAt: null,
      organisation: {
        status: "active",
        organisationType: "care_provider",
        verificationStatus: "verified",
      },
    });
    expect(call?.select?.organisation).toEqual({ select: { name: true } });
    expect(call?.select).not.toHaveProperty("providerCapabilityEvidence");
    expect(call?.select).not.toHaveProperty("participant");
    expect(call).not.toHaveProperty("include");
    expect(call).not.toHaveProperty("take");
  });

  it("filters the complete approved set by locality and ALL mandatory capabilities before the page limit", async () => {
    const nonLocal = Array.from({ length: 60 }, (_, index) => ({
      ...offering("a-" + String(index).padStart(3, "0")),
      serviceAreas: ["St Marys, NSW"],
    }));
    useRows([
      ...nonLocal,
      { ...offering("b-missing-access"), accessibilityFeatures: ["step_free"] },
      {
        ...offering("c-missing-communication"),
        communicationCapabilities: ["aac"],
      },
      { ...offering("d-wrong-service"), serviceType: "transport" },
      offering("z-matching"),
    ]);
    const result = await searchLocalOfferings({
      suburb: "  Mount_Druitt ",
      state: "nsw",
      serviceType: "Community Support",
      accessFeatures: ["Step Free", "accessible_toilet"],
      communicationCapabilities: ["AAC", "easy_read"],
      limit: 1,
    });
    expect(result.results.map((item) => item.offeringId)).toEqual([
      "z-matching",
    ]);
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
    expect(prisma.providerServiceOffering.findMany).toHaveBeenCalledOnce();
  });

  it("uses exact service coverage and never infers state from an office or nearby suburb", () => {
    expect(
      offeringCoversLocality(["Mount Druitt, NSW"], "mount druitt", "NSW"),
    ).toBe(true);
    expect(
      offeringCoversLocality(["Mount Druitt NSW"], "Mount Druitt", "NSW"),
    ).toBe(true);
    expect(offeringCoversLocality(["Mount Druitt"], "Mount Druitt")).toBe(true);
    expect(
      offeringCoversLocality(["Mount Druitt"], "Mount Druitt", "NSW"),
    ).toBe(false);
    expect(
      offeringCoversLocality(["Mount Druitt, VIC"], "Mount Druitt", "NSW"),
    ).toBe(false);
    expect(offeringCoversLocality(["Mount Druitt"], "Druitt")).toBe(false);
    expect(
      offeringCoversLocality(["St Marys", "Western Sydney"], "Mount Druitt"),
    ).toBe(false);
  });

  it("preserves stable offering identities and keyset pagination after mandatory filters", async () => {
    useRows([offering("offer-c"), offering("offer-a"), offering("offer-b")]);
    const first = await searchLocalOfferings({
      suburb: "Mount Druitt",
      limit: 2,
    });
    expect(first.results.map((row) => row.offeringId)).toEqual([
      "offer-a",
      "offer-b",
    ]);
    expect(first.nextCursor).toBe("offer-b");
    expect(first.hasMore).toBe(true);
    const second = await searchLocalOfferings({
      suburb: "Mount Druitt",
      limit: 2,
      cursor: first.nextCursor!,
    });
    expect(second.results.map((row) => row.offeringId)).toEqual(["offer-c"]);
    expect(second.nextCursor).toBeNull();
    expect(second.hasMore).toBe(false);
  });

  it("projects only approved public fields without claiming availability or verified capabilities", async () => {
    useRows([
      {
        ...offering(),
        contactEmail: "private@example.test",
        participantId: "private-participant",
        documentUrl: "private-document",
        notes: "Private internal note",
      } as ReturnType<typeof offering>,
    ]);
    const response = await searchLocalOfferings({ suburb: "Mount Druitt" });
    const result = response.results[0]!;
    expect(localSearchResponseSchema.safeParse(response).success).toBe(true);
    expect(result.availability).toBe("unknown");
    expect(result.evidence).toEqual({ status: "declared", expiresAt: null });
    expect(result.action).toBe("review_private_care_draft");
    expect(result.provenance).toEqual({
      source: "provider_service_catalogue",
      sourceId: "offering-1",
      publication: "approved_for_local",
    });
    expect(result.freshness.updatedAt).toBe("2026-11-30T00:00:00.000Z");
    for (const field of [
      "contactEmail",
      "participantId",
      "documentUrl",
      "notes",
      "organisation",
    ]) {
      expect(result).not.toHaveProperty(field);
    }
  });

  it("distinguishes unknown and expired declarations and excludes expired claims from mandatory capability matching", async () => {
    useRows([
      {
        ...offering("unknown"),
        accessibilityFeatures: [],
        communicationCapabilities: [],
      },
      {
        ...offering("expired"),
        evidenceExpiresAt: new Date("2026-12-08T00:00:00.000Z"),
      },
      offering("current"),
    ]);
    const all = await searchLocalOfferings({ suburb: "Mount Druitt" });
    expect(
      Object.fromEntries(
        all.results.map((row) => [row.offeringId, row.evidence.status]),
      ),
    ).toEqual({
      current: "declared",
      expired: "expired",
      unknown: "unknown",
    });
    const constrained = await searchLocalOfferings({
      suburb: "Mount Druitt",
      accessFeatures: ["step_free"],
    });
    expect(constrained.results.map((row) => row.offeringId)).toEqual([
      "current",
    ]);
  });

  it("revalidates a specifically selected offering through the supplied draft transaction, without a search page limit", async () => {
    vi.stubEnv("MAPABLE_LOCAL_PUBLIC_OFFERING_IDS", "offer-after-first-page");
    const findMany = vi
      .fn()
      .mockResolvedValue([offering("offer-after-first-page")]);
    const transaction = {
      providerServiceOffering: { findMany },
    } as unknown as LocalDiscoveryDatabase;
    const result = await getLocalOfferingForRequest(
      {
        offeringId: "offer-after-first-page",
        suburb: "Mount Druitt",
        state: "NSW",
      },
      transaction,
    );
    expect(result?.offeringId).toBe("offer-after-first-page");
    expect(findMany.mock.calls[0]?.[0].where.id).toEqual({
      in: ["offer-after-first-page"],
    });
    expect(findMany.mock.calls[0]?.[0]).not.toHaveProperty("take");
    expect(prisma.providerServiceOffering.findMany).not.toHaveBeenCalled();
    expect(
      await getLocalOfferingForRequest(
        { offeringId: "offer-after-first-page", suburb: "St Marys" },
        transaction,
      ),
    ).toBeNull();
    findMany.mockResolvedValueOnce([]);
    expect(
      await getLocalOfferingForRequest(
        { offeringId: "offer-after-first-page", suburb: "Mount Druitt" },
        transaction,
      ),
    ).toBeNull();
  });

  it("validates the public result contract and rejects accidental private fields or stronger claims", async () => {
    useRows([offering()]);
    const result = (await searchLocalOfferings({ suburb: "Mount Druitt" }))
      .results[0]!;
    expect(localOfferingSchema.safeParse(result).success).toBe(true);
    expect(
      localOfferingSchema.safeParse({ ...result, availability: "available" })
        .success,
    ).toBe(false);
    expect(
      localOfferingSchema.safeParse({
        ...result,
        contactEmail: "private@example.test",
      }).success,
    ).toBe(false);
    expect(
      localOfferingSchema.safeParse({
        ...result,
        evidence: { ...result.evidence, status: "verified" },
      }).success,
    ).toBe(false);
    expect(
      localOfferingSchema.safeParse({
        ...result,
        evidence: { ...result.evidence, documentUrl: "private-document" },
      }).success,
    ).toBe(false);
  });

  it("revalidates every private draft criterion against current declarations, including expiry, without writing", async () => {
    vi.stubEnv("MAPABLE_LOCAL_PUBLIC_OFFERING_IDS", "offering-1");
    const findMany = vi.fn().mockResolvedValue([offering()]);
    const create = vi.fn();
    const update = vi.fn();
    const transaction = {
      providerServiceOffering: { findMany, create, update },
      careRequest: { create },
    } as unknown as LocalDiscoveryDatabase;
    const input = {
      offeringId: "offering-1",
      suburb: "Mount Druitt",
      state: "NSW",
      searchCriteria: {
        serviceType: "Community Support",
        accessFeatures: ["step_free", "accessible_toilet"],
        communicationCapabilities: ["AAC", "easy_read"],
      },
    };
    expect(
      (await getLocalOfferingForRequest(input, transaction))?.offeringId,
    ).toBe("offering-1");
    for (const changed of [
      { ...offering(), accessibilityFeatures: ["step_free"] },
      { ...offering(), communicationCapabilities: ["aac"] },
      { ...offering(), serviceType: "transport" },
      {
        ...offering(),
        evidenceExpiresAt: new Date("2026-12-09T00:00:00.000Z"),
      },
    ]) {
      findMany.mockResolvedValueOnce([changed]);
      expect(await getLocalOfferingForRequest(input, transaction)).toBeNull();
    }
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("keeps flags disabled by default and makes requests depend on Local", async () => {
    vi.stubEnv("MAPABLE_LOCAL_ENABLED", undefined);
    vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "true");
    expect(getLocalConfig()).toMatchObject({
      enabled: false,
      requestsEnabled: false,
    });
    await expect(
      searchLocalOfferings({ suburb: "Mount Druitt" }),
    ).rejects.toThrow("LOCAL_DISABLED");
    expect(
      await getLocalOfferingForRequest({
        offeringId: "offering-1",
        suburb: "Mount Druitt",
      }),
    ).toBeNull();
    vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
    expect(getLocalConfig().requestsEnabled).toBe(true);
    vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", undefined);
    expect(getLocalConfig().requestsEnabled).toBe(false);
  });

  it("fails closed on malformed or oversized publication approval lists", () => {
    vi.stubEnv("MAPABLE_LOCAL_PUBLIC_OFFERING_IDS", "valid,not an id");
    expect(getLocalConfig().publicOfferingIds).toEqual([]);
    vi.stubEnv(
      "MAPABLE_LOCAL_PUBLIC_OFFERING_IDS",
      Array.from({ length: 501 }, (_, n) => "id-" + n).join(","),
    );
    expect(getLocalConfig().publicOfferingIds).toEqual([]);
    vi.stubEnv(
      "MAPABLE_LOCAL_PUBLIC_OFFERING_IDS",
      " offer-1,offer-1, offer-2 ",
    );
    expect(getLocalConfig().publicOfferingIds).toEqual(["offer-1", "offer-2"]);
  });
});

describe("Local search input contract", () => {
  it("normalises private draft criteria and rejects fields beyond the declared search requirements", () => {
    expect(
      localSearchCriteriaSchema.parse({
        serviceType: "Community_Support",
        accessFeatures: ["step_free", "Step Free"],
        communicationCapabilities: ["AAC"],
      }),
    ).toEqual({
      serviceType: "community support",
      accessFeatures: ["step free"],
      communicationCapabilities: ["aac"],
    });
    expect(
      localSearchCriteriaSchema.safeParse({
        participantId: "injected-participant",
      }).success,
    ).toBe(false);
  });

  it("normalises bounded inputs and requires every repeated or comma-separated feature", () => {
    const query = parseLocalSearchParams(
      new URLSearchParams(
        "suburb=Mount+Druitt&state=nsw&accessFeatures=step_free,accessible_toilet&communicationCapabilities=aac&communicationCapabilities=easy_read",
      ),
    );
    expect(query).toMatchObject({
      suburb: "mount druitt",
      state: "NSW",
      accessFeatures: ["step free", "accessible toilet"],
      communicationCapabilities: ["aac", "easy read"],
      limit: 20,
    });
  });

  it.each([
    {},
    { suburb: "" },
    { suburb: "a".repeat(101) },
    { suburb: "Mount\nDruitt" },
    { suburb: "Mount Druitt", state: "ZZ" },
    { suburb: "Mount Druitt", limit: 51 },
    { suburb: "Mount Druitt", limit: 0 },
    { suburb: "Mount Druitt", limit: "NaN" },
    { suburb: "Mount Druitt", accessFeatures: Array(11).fill("step_free") },
    { suburb: "Mount Druitt", cursor: "bad/cursor" },
  ])("rejects invalid query %j", (input) => {
    expect(localSearchQuerySchema.safeParse(input).success).toBe(false);
  });

  it("rejects unknown fields and ambiguous repeated scalar parameters", () => {
    expect(() =>
      parseLocalSearchParams(
        new URLSearchParams("suburb=Mount+Druitt&suburb=St+Marys"),
      ),
    ).toThrow();
    expect(() =>
      parseLocalSearchParams(
        new URLSearchParams("suburb=Mount+Druitt&diagnosis=private"),
      ),
    ).toThrow();
    expect(() =>
      parseLocalSearchParams(
        new URLSearchParams("suburb=Mount+Druitt&accessFeatures="),
      ),
    ).toThrow();
  });
});
