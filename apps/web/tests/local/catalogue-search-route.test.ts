import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/local/catalogue-query", () => ({
  searchPersistentLocalOfferings: vi.fn(),
}));
vi.mock("@/lib/local/discovery-service", () => ({
  searchLocalOfferings: vi.fn(),
}));

import { GET } from "@/app/api/local/search/route";
import { searchPersistentLocalOfferings } from "@/lib/local/catalogue-query";
import { LocalCatalogueTokenError } from "@/lib/local/catalogue-tokens";
import { searchLocalOfferings } from "@/lib/local/discovery-service";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
  vi.stubEnv("MAPABLE_LOCAL_CATALOGUE_MODE", "persistent");
  vi.mocked(searchPersistentLocalOfferings).mockResolvedValue({
    catalogueVersion: 2,
    results: [],
    nextCursor: null,
    hasMore: false,
    requestsEnabled: false,
    checkedAt: "2026-12-14T00:00:00.000Z",
  });
});
afterEach(() => vi.unstubAllEnvs());

const request = (suffix: string) =>
  new Request(`https://mapable.example/api/local/search?${suffix}`);

describe("persistent public catalogue route", () => {
  it("validates v2 criteria and delivery scope before calling the persistent query", async () => {
    const response = await GET(
      request(
        "catalogueVersion=2&suburb=Mount_Druitt&state=nsw&deliveryMode=AT_PROVIDER&accessFeatures=step_free&communicationCapabilities=AAC",
      ),
    );
    expect(response.status).toBe(200);
    expect(searchPersistentLocalOfferings).toHaveBeenCalledWith({
      catalogueVersion: 2,
      suburb: "mount druitt",
      state: "NSW",
      deliveryMode: "AT_PROVIDER",
      accessFeatures: ["step free"],
      communicationCapabilities: ["aac"],
      limit: 20,
    });
    expect(searchLocalOfferings).not.toHaveBeenCalled();
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });

  it.each([
    "suburb=Mount+Druitt",
    "catalogueVersion=2&suburb=Mount+Druitt&organisationId=forged",
    "catalogueVersion=2&suburb=Mount+Druitt&catalogueVersion=2",
    "catalogueVersion=2&suburb=Mount+Druitt&deliveryMode=nearby",
    "catalogueVersion=2&suburb=Mount+Druitt&limit=501",
    "catalogueVersion=2&suburb=Mount+Druitt&communicationCapabilities=",
  ])("rejects invalid v2 input before querying: %s", async (params) => {
    const response = await GET(request(params));
    expect(response.status).toBe(400);
    expect(searchPersistentLocalOfferings).not.toHaveBeenCalled();
    expect(searchLocalOfferings).not.toHaveBeenCalled();
  });

  it("returns an actionable expired cursor error while preserving requirements", async () => {
    vi.mocked(searchPersistentLocalOfferings).mockRejectedValue(
      new LocalCatalogueTokenError("INVALID_LOCAL_CURSOR"),
    );
    const response = await GET(
      request(
        "catalogueVersion=2&suburb=Mount+Druitt&cursor=expired-signed-cursor&accessFeatures=step_free",
      ),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("INVALID_LOCAL_CURSOR");
    expect(searchLocalOfferings).not.toHaveBeenCalled();
  });

  it("fails unavailable without publishing allowlist substitutes or private dependency errors", async () => {
    vi.stubEnv("MAPABLE_LOCAL_PUBLIC_OFFERING_IDS", "pilot-approved-id");
    vi.mocked(searchPersistentLocalOfferings).mockRejectedValue(
      new Error("private dependency information"),
    );
    const response = await GET(
      request("catalogueVersion=2&suburb=Mount+Druitt"),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Local search is temporarily unavailable.",
      code: "LOCAL_SEARCH_UNAVAILABLE",
    });
    expect(searchLocalOfferings).not.toHaveBeenCalled();
  });
});
