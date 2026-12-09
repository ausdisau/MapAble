import { describe, expect, it } from "vitest";

import {
  CORE_HUB_SECTIONS,
  getCoreHubSections,
} from "@/lib/platform/core-ui/navigation";

describe("Local navigation capability gate", () => {
  it("does not expose Local until a server caller enables its capability", () => {
    expect(
      getCoreHubSections()
        .flatMap((section) => section.links)
        .some((link) => link.href === "/local"),
    ).toBe(false);
    expect(
      getCoreHubSections({ localEnabled: false })
        .flatMap((section) => section.links)
        .some((link) => link.href === "/local"),
    ).toBe(false);
    expect(
      getCoreHubSections({ localEnabled: true })
        .flatMap((section) => section.links)
        .filter((link) => link.href === "/local"),
    ).toHaveLength(1);
    expect(
      CORE_HUB_SECTIONS.flatMap((section) => section.links).some(
        (link) => link.href === "/local",
      ),
    ).toBe(false);
  });
});
