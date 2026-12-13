// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocalDiscovery } from "@/components/local/LocalDiscovery";
import type { LocalOfferingV2 } from "@/lib/local/catalogue-contracts";

const offering: LocalOfferingV2 = {
  offeringId: "offering-1",
  organisationId: "org-1",
  organisationName: "Synthetic provider",
  title: "Scoped community support",
  description: "Synthetic support details.",
  serviceType: "community access",
  publication: {
    revisionId: "revision-1",
    version: 1,
    publicContentHash: "a".repeat(64),
    publishedUnder: "provider_permission_and_operator_approval",
  },
  matchedCoverage: {
    coverageId: "coverage-1",
    locality: { suburb: "parramatta", state: "NSW" },
    scopeLabel: "Parramatta community setting",
    deliveryMode: "AT_PARTICIPANT",
    assertedAt: "2026-12-14T00:00:00.000Z",
    expiresAt: "2027-01-14T00:00:00.000Z",
    features: [
      {
        kind: "COMMUNICATION",
        key: "aac",
        label: "AAC",
        value: "SUPPORTED",
        basis: "provider_declared",
        status: "current",
        assertedAt: "2026-12-14T00:00:00.000Z",
        expiresAt: "2027-01-14T00:00:00.000Z",
      },
    ],
  },
  hasOtherMatchingCoverage: true,
  checkedAt: "2026-12-14T00:00:00.000Z",
  reviewToken: "synthetic-review-token-one",
  availability: "unknown",
  action: "review_private_care_draft",
};
function response(
  results: LocalOfferingV2[] = [offering],
  cursor: string | null = null,
) {
  return new Response(
    JSON.stringify({
      catalogueVersion: 2,
      results,
      nextCursor: cursor,
      hasMore: cursor !== null,
      requestsEnabled: true,
      checkedAt: "2026-12-14T00:00:00.000Z",
    }),
    { status: 200 },
  );
}
const fetchMock = vi.fn<typeof fetch>();
async function search() {
  fireEvent.change(screen.getByLabelText("Town or suburb"), {
    target: { value: "Parramatta" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Find local services" }));
  await screen.findByRole("heading", { name: offering.title });
}
async function choose() {
  fireEvent.click(
    screen.getByRole("button", { name: /Review a private draft for/ }),
  );
  await screen.findByRole("heading", {
    name: "Review your private support draft",
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("persistent catalogue participant interface", () => {
  it("retains unfamiliar required terms when choosing known features and when no match exists", async () => {
    fetchMock.mockResolvedValue(response([]));
    render(<LocalDiscovery requestsEnabled catalogueMode="persistent" />);
    fireEvent.change(screen.getByLabelText("Town or suburb"), {
      target: { value: "Parramatta" },
    });
    fireEvent.change(screen.getByLabelText("Required communication support"), {
      target: { value: "my exact communication method" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: "AAC communication" }),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Step free" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Find local services" }),
    );
    await screen.findByText(/Your required features remain selected/);
    const url = new URL(
      String(fetchMock.mock.calls[0][0]),
      "https://mapable.example",
    );
    expect(url.searchParams.get("catalogueVersion")).toBe("2");
    expect(url.searchParams.getAll("communicationCapabilities")).toEqual([
      "my exact communication method",
      "aac",
    ]);
    expect(url.searchParams.getAll("accessFeatures")).toEqual(["step free"]);
    expect(
      (
        screen.getByLabelText(
          "Required communication support",
        ) as HTMLInputElement
      ).value,
    ).toBe("my exact communication method, aac");
    expect(screen.queryByText(/Try fewer optional features/i)).toBeNull();
  });

  it("shows selected setting and honest evidence, then replaces pages without accumulating results", async () => {
    fetchMock.mockResolvedValueOnce(
      response([offering], "signed-next-cursor-one"),
    );
    fetchMock.mockResolvedValueOnce(
      response([
        {
          ...offering,
          offeringId: "offering-2",
          title: "Second bounded result",
        },
      ]),
    );
    render(<LocalDiscovery requestsEnabled catalogueMode="persistent" />);
    await search();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Services for Parramatta" }),
    );
    expect(screen.getByText("Not confirmed")).toBeTruthy();
    expect(screen.getByText(/Parramatta community setting/)).toBeTruthy();
    expect(screen.getByText(/provider declared/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next services" }));
    await screen.findByRole("heading", { name: "Second bounded result" });
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Services for Parramatta" }),
    );
    expect(screen.queryByRole("heading", { name: offering.title })).toBeNull();
    expect(
      within(
        screen.getByRole("list", { name: "Local support services" }),
      ).getAllByRole("listitem")[0].textContent,
    ).toContain("Second bounded result");
    expect(
      screen.getByRole("button", { name: "Previous services" }),
    ).toBeTruthy();
    const url = new URL(
      String(fetchMock.mock.calls[1][0]),
      "https://mapable.example",
    );
    expect(url.searchParams.get("cursor")).toBe("signed-next-cursor-one");
    expect(url.searchParams.get("suburb")).toBe("Parramatta");
  });

  it("binds a private save to the reviewed revision and scope, with actor identity absent", async () => {
    fetchMock.mockResolvedValueOnce(response());
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ request: { id: "private-draft", status: "draft" } }),
        { status: 201 },
      ),
    );
    render(<LocalDiscovery requestsEnabled catalogueMode="persistent" />);
    fireEvent.change(screen.getByLabelText("Required communication support"), {
      target: { value: "AAC" },
    });
    fireEvent.change(screen.getByLabelText("Delivery setting (optional)"), {
      target: { value: "AT_PARTICIPANT" },
    });
    await search();
    await choose();
    fireEvent.change(screen.getByLabelText("What support would you like?"), {
      target: { value: "My private support story." },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /I have reviewed these details/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByRole("heading", { name: "Your private draft is saved" });
    const body = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(body).toMatchObject({
      version: 2,
      source: {
        offeringId: "offering-1",
        revisionId: "revision-1",
        coverageId: "coverage-1",
        publicationVersion: 1,
        publicContentHash: "a".repeat(64),
        reviewToken: offering.reviewToken,
      },
      deliveryMode: "AT_PARTICIPANT",
      searchCriteria: {
        communicationCapabilities: ["aac"],
        accessFeatures: [],
      },
      description: "My private support story.",
      reviewed: true,
    });
    for (const key of [
      "participantId",
      "actorId",
      "assignedOrganisationId",
      "shareAccessibility",
    ])
      expect(body).not.toHaveProperty(key);
    expect(
      screen.getByText(/No provider has received this draft/),
    ).toBeTruthy();
  });

  it("refreshes a blocked review on a later results page without losing the story", async () => {
    const firstPage = {
      ...offering,
      offeringId: "offering-first",
      title: "First results page",
    };
    fetchMock.mockResolvedValueOnce(
      response([firstPage], "next-page-cursor-one"),
    );
    fetchMock.mockResolvedValueOnce(response());
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "REVIEW_REFRESH_REQUIRED" }), {
        status: 409,
      }),
    );
    fetchMock.mockResolvedValueOnce(
      response([firstPage], "next-page-cursor-two"),
    );
    fetchMock.mockResolvedValueOnce(
      response([{ ...offering, reviewToken: "later-page-refreshed-token" }]),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          request: { id: "later-page-draft", status: "draft" },
        }),
        { status: 201 },
      ),
    );
    render(<LocalDiscovery requestsEnabled catalogueMode="persistent" />);
    fireEvent.change(screen.getByLabelText("Town or suburb"), {
      target: { value: "Parramatta" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Find local services" }),
    );
    await screen.findByRole("heading", { name: "First results page" });
    fireEvent.click(screen.getByRole("button", { name: "Next services" }));
    await screen.findByRole("heading", { name: offering.title });
    await choose();
    fireEvent.change(screen.getByLabelText("What support would you like?"), {
      target: { value: "My story from the second results page." },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /I have reviewed these details/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Find local services" }),
    );
    await screen.findByRole("heading", { name: "First results page" });
    fireEvent.click(screen.getByRole("button", { name: "Next services" }));
    await screen.findByRole("heading", { name: offering.title });
    await choose();
    expect(
      (
        screen.getByLabelText(
          "What support would you like?",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("My story from the second results page.");
    const reviewed = screen.getByRole("checkbox", {
      name: /I have reviewed these details/,
    });
    expect((reviewed as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(reviewed);
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByRole("heading", { name: "Your private draft is saved" });
    const saves = fetchMock.mock.calls.filter(
      ([, options]) => options?.method === "POST",
    );
    expect(JSON.parse(String(saves[1][1]?.body)).idempotencyKey).toBe(
      JSON.parse(String(saves[0][1]?.body)).idempotencyKey,
    );
  });

  it("keeps a story and retry identity when a catalogue token is refreshed", async () => {
    let searches = 0;
    let saves = 0;
    const bodies: Record<string, unknown>[] = [];
    fetchMock.mockImplementation(async (_input, options) => {
      if (options?.method === "POST") {
        bodies.push(JSON.parse(String(options.body)));
        saves += 1;
        return saves === 1
          ? new Response(JSON.stringify({ code: "REVIEW_REFRESH_REQUIRED" }), {
              status: 409,
            })
          : new Response(
              JSON.stringify({
                request: { id: "saved-private-draft", status: "draft" },
              }),
              { status: 201 },
            );
      }
      searches += 1;
      return response([
        {
          ...offering,
          reviewToken:
            searches === 1
              ? offering.reviewToken
              : "synthetic-refreshed-review-token",
        },
      ]);
    });
    render(<LocalDiscovery requestsEnabled catalogueMode="persistent" />);
    await search();
    await choose();
    fireEvent.change(screen.getByLabelText("What support would you like?"), {
      target: { value: "Keep my communication needs and story." },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /I have reviewed these details/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByRole("alert");
    expect(
      (
        screen.getByLabelText(
          "What support would you like?",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Keep my communication needs and story.");
    fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
    expect(document.activeElement?.id).toBe("local-review-offering-1");
    await search();
    await choose();
    expect(
      (
        screen.getByLabelText(
          "What support would you like?",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Keep my communication needs and story.");
    fireEvent.click(
      screen.getByRole("checkbox", { name: /I have reviewed these details/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByRole("heading", { name: "Your private draft is saved" });
    expect(bodies).toHaveLength(2);
    expect(bodies[1].idempotencyKey).toBe(bodies[0].idempotencyKey);
    expect((bodies[1].source as { reviewToken: string }).reviewToken).toBe(
      "synthetic-refreshed-review-token",
    );
  });
});
