import { afterEach, describe, expect, it, vi } from "vitest";

import { getLocalConfig } from "@/lib/config/local";
import {
  localCatalogueDraftContentV2Schema,
  parseLocalSearchV2Params,
} from "@/lib/local/catalogue-contracts";

afterEach(() => vi.unstubAllEnvs());

describe("persistent catalogue input boundaries", () => {
  it("normalizes but never removes an unfamiliar mandatory requirement", () => {
    const query = parseLocalSearchV2Params(
      new URLSearchParams(
        "catalogueVersion=2&suburb=Mount_Druitt&accessFeatures=unfamiliar_need&communicationCapabilities=AAC",
      ),
    );
    expect(query.accessFeatures).toEqual(["unfamiliar need"]);
    expect(query.communicationCapabilities).toEqual(["aac"]);
    expect(query.suburb).toBe("mount druitt");
  });

  it.each([
    "suburb=Mount+Druitt",
    "catalogueVersion=1&suburb=Mount+Druitt",
    "catalogueVersion=2&suburb=Mount+Druitt&limit=51",
    "catalogueVersion=2&catalogueVersion=2&suburb=Mount+Druitt",
    "catalogueVersion=2&suburb=Mount+Druitt&deliveryMode=REMOTE&deliveryMode=AT_PROVIDER",
    "catalogueVersion=2&suburb=Mount+Druitt&state=ZZ",
    "catalogueVersion=2&suburb=Mount+Druitt&orgId=forged",
    "catalogueVersion=2&suburb=Mount+Druitt&accessFeatures=",
    "catalogueVersion=2&suburb=Mount+Druitt&cursor=old-bare-id",
    "catalogueVersion=2&suburb=Mount+Druitt&accessFeatures=" +
      Array.from({ length: 11 }, (_, i) => `f${i}`).join(","),
  ])("rejects malformed or extra search input before SQL", (raw) => {
    expect(() => parseLocalSearchV2Params(new URLSearchParams(raw))).toThrow();
  });

  it("allows an incomplete private provider draft to be saved", () => {
    const draft = localCatalogueDraftContentV2Schema.parse({
      version: 2,
      title: "",
      description: "",
      serviceTypeLabel: "",
      coverages: [
        {
          coverageKey: "partial-1",
          suburb: "",
          sourceLabel: "",
          scopeLabel: "",
          deliveryMode: "UNSPECIFIED",
          assertedAt: null,
          validFrom: null,
          expiresAt: null,
          assertions: [],
        },
      ],
    });
    expect(draft.coverages[0]?.expiresAt).toBeNull();
  });

  it("defaults to the bounded pilot and keeps every enable flag off", () => {
    vi.stubEnv("MAPABLE_LOCAL_ENABLED", "false");
    vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "false");
    vi.stubEnv("MAPABLE_LOCAL_MANAGEMENT_ENABLED", "false");
    vi.stubEnv("MAPABLE_LOCAL_CATALOGUE_MODE", undefined);
    expect(getLocalConfig()).toMatchObject({
      catalogueMode: "pilot_allowlist",
      enabled: false,
      requestsEnabled: false,
      managementEnabled: false,
    });
  });

  it("fails closed on a misspelled mode instead of reverting to an allowlist", () => {
    vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
    vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "true");
    vi.stubEnv("MAPABLE_LOCAL_MANAGEMENT_ENABLED", "true");
    vi.stubEnv("MAPABLE_LOCAL_CATALOGUE_MODE", "persistant");
    expect(getLocalConfig()).toMatchObject({
      catalogueMode: null,
      enabled: false,
      requestsEnabled: false,
      managementEnabled: false,
    });
  });
});
