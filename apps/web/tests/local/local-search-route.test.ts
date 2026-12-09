import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/local/discovery-service", () => ({
  searchLocalOfferings: vi.fn(),
}));

import { GET } from "@/app/api/local/search/route";
import { localSearchResponseSchema } from "@/lib/local/contracts";
import { searchLocalOfferings } from "@/lib/local/discovery-service";

describe("public Local search route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
    vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "false");
    vi.mocked(searchLocalOfferings).mockResolvedValue({
      results: [],
      nextCursor: null,
      hasMore: false,
      requestsEnabled: false,
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("allows public discovery with validated mandatory filters and no cache", async () => {
    const response = await GET(
      new Request(
        "https://mapable.example/api/local/search?suburb=Mount+Druitt&state=nsw&accessFeatures=step_free&communicationCapabilities=aac&limit=5",
      ),
    );
    expect(response.status).toBe(200);
    expect(searchLocalOfferings).toHaveBeenCalledWith({
      suburb: "mount druitt",
      state: "NSW",
      accessFeatures: ["step free"],
      communicationCapabilities: ["aac"],
      limit: 5,
    });
    expect(
      localSearchResponseSchema.safeParse(await response.json()).success,
    ).toBe(true);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(response.headers.get("Pragma")).toBe("no-cache");
  });

  it("does not call discovery while the feature is disabled", async () => {
    vi.stubEnv("MAPABLE_LOCAL_ENABLED", "false");
    const response = await GET(
      new Request(
        "https://mapable.example/api/local/search?suburb=Mount+Druitt",
      ),
    );
    expect(response.status).toBe(503);
    expect((await response.json()).code).toBe("LOCAL_DISABLED");
    expect(searchLocalOfferings).not.toHaveBeenCalled();
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });

  it.each([
    "",
    "?suburb=",
    "?suburb=Mount+Druitt&state=ZZ",
    "?suburb=Mount+Druitt&limit=500",
    "?suburb=Mount+Druitt&suburb=St+Marys",
    "?suburb=Mount+Druitt&diagnosis=private",
    "?suburb=Mount+Druitt&accessFeatures=",
    "?suburb=" + "a".repeat(9000),
  ])(
    "rejects invalid public queries without forwarding them",
    async (query) => {
      const response = await GET(
        new Request("https://mapable.example/api/local/search" + query),
      );
      expect(response.status).toBe(400);
      expect((await response.json()).code).toBe("INVALID_LOCAL_SEARCH");
      expect(searchLocalOfferings).not.toHaveBeenCalled();
      expect(response.headers.get("Cache-Control")).toContain("no-store");
    },
  );

  it("returns a generic unavailable state without logging or exposing location, support needs or database errors", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.mocked(searchLocalOfferings).mockRejectedValue(
      new Error("Private diagnosis in Mount Druitt; database credentials"),
    );
    const response = await GET(
      new Request(
        "https://mapable.example/api/local/search?suburb=Mount+Druitt",
      ),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Local search is temporarily unavailable.",
      code: "LOCAL_SEARCH_UNAVAILABLE",
    });
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });
});
