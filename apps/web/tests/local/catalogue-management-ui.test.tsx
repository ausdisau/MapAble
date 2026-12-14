// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocalCatalogueManagement } from "@/components/provider/LocalCatalogueManagement";
import type { LocalCatalogueDraftContentV2 } from "@/lib/local/catalogue-contracts";

const hash = "a".repeat(64);
const content: LocalCatalogueDraftContentV2 = {
  version: 2,
  title: "Synthetic community support",
  description: "A synthetic public service description.",
  serviceTypeLabel: "community access",
  coverages: [
    {
      coverageKey: "coverage-key",
      suburb: "Parramatta",
      state: "NSW",
      sourceLabel: "Provider declaration",
      scopeLabel: "Parramatta community setting",
      deliveryMode: "AT_PARTICIPANT",
      assertedAt: "2026-12-14T00:00:00.000Z",
      validFrom: "2026-12-14T00:00:00.000Z",
      expiresAt: "2027-01-14T00:00:00.000Z",
      assertions: [
        {
          kind: "COMMUNICATION",
          featureKey: "aac",
          label: "AAC",
          value: "SUPPORTED",
          basis: "PROVIDER_DECLARED",
          assertedAt: "2026-12-14T00:00:00.000Z",
          validFrom: "2026-12-14T00:00:00.000Z",
          expiresAt: "2027-01-14T00:00:00.000Z",
          sourceEvidenceId: null,
        },
      ],
    },
  ],
};
function makeDetail() {
  return {
    offeringId: "offering-one",
    organisationId: "org-one",
    sourceOfferingUpdatedAt: "2026-12-14T00:00:00.000Z",
    status: "UNPUBLISHED",
    entryVersion: 0,
    draftVersion: 1,
    termsVersion: "local-publication-1",
    content: structuredClone(content),
    preview: {
      publicContentHash: hash,
      content: {
        ...structuredClone(content),
        organisationName: "Synthetic provider",
      },
      valid: true,
      errors: [] as string[],
    },
    currentPublic: null,
    pendingGrant: null as null | {
      id: string;
      revisionId: string;
      publicContentHash: string;
      validUntil: string;
      content: typeof content & { organisationName: string };
      assertions: {
        id: string;
        kind: string;
        featureKey: string;
        coverageId: string;
        basis: string;
        sourceEvidenceId: string;
        scopeLabel: string;
        source: {
          id: string;
          source: string;
          serviceType: string;
          geography: string;
          status: string;
          permittedPurposes: string[];
          effectiveAt: string;
          expiresAt: string;
          localEvidenceVersion: number;
        };
      }[];
    },
    evidenceSources: [],
  };
}
let detail = makeDetail();
let postStatus = 200;
const commands: {
  url: string;
  body: Record<string, unknown>;
  options: RequestInit | undefined;
}[] = [];
const fetchMock = vi.fn<typeof fetch>();
function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}
function installApi() {
  fetchMock.mockImplementation(async (input, options) => {
    const url = new URL(String(input), "https://mapable.example");
    if (options?.method === "POST") {
      const body = JSON.parse(String(options.body)) as Record<string, unknown>;
      commands.push({ url: url.pathname, body, options });
      if (postStatus !== 200)
        return response({ code: "VERSION_CONFLICT" }, postStatus);
      if (url.pathname.endsWith("/draft")) {
        detail = {
          ...detail,
          draftVersion: detail.draftVersion + 1,
          content: body.content as LocalCatalogueDraftContentV2,
        };
        detail.preview = {
          ...detail.preview,
          content: {
            ...detail.content,
            organisationName: "Synthetic provider",
          },
        };
      }
      return response({ created: true });
    }
    if (url.pathname.endsWith("/organisations"))
      return response({
        organisations: [{ id: "org-one", name: "Synthetic provider" }],
        nextCursor: null,
        hasMore: false,
      });
    if (url.pathname.endsWith("/offering-one")) return response(detail);
    const second = url.searchParams.has("cursor");
    return response({
      offerings: [
        {
          offeringId: second ? "offering-two" : "offering-one",
          title: second ? "Second catalogue page" : content.title,
          sourceOfferingUpdatedAt: detail.sourceOfferingUpdatedAt,
          status: detail.status,
          entryVersion: detail.entryVersion,
          draftVersion: detail.draftVersion,
        },
      ],
      nextCursor: second ? null : "offering-one",
      hasMore: !second,
    });
  });
}
async function openEditor(mode: "provider" | "reviewer" = "provider") {
  render(<LocalCatalogueManagement mode={mode} />);
  fireEvent.click(
    await screen.findByRole("button", {
      name: `${mode === "provider" ? "Edit" : "Review"} catalogue details for ${content.title}`,
    }),
  );
  await screen.findByRole("heading", {
    name: `${mode === "provider" ? "Manage" : "Review"} ${content.title}`,
  });
}

beforeEach(() => {
  // The fixture's finite permission and evidence dates must not age with CI.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T01:00:00.000Z"));
  detail = makeDetail();
  postStatus = 200;
  commands.length = 0;
  fetchMock.mockReset();
  installApi();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("accessible provider catalogue management", () => {
  it("saves incomplete work privately without granting publication or manufacturing evidence dates", async () => {
    await openEditor();
    fireEvent.change(screen.getByLabelText("Service title"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add a service area" }));
    expect(
      (
        screen.getByLabelText(
          "Area information last checked (your local time)",
        ) as HTMLInputElement
      ).value,
    ).toBe("");
    fireEvent.click(
      screen.getByRole("button", { name: "Save private catalogue draft" }),
    );
    await waitFor(() => expect(commands).toHaveLength(1));
    expect(commands[0].url).toBe("/api/provider/local-catalogue/draft");
    expect(commands[0].body).toMatchObject({
      offeringId: "offering-one",
      expectedDraftVersion: 1,
      sourceOfferingUpdatedAt: detail.sourceOfferingUpdatedAt,
      content: {
        title: "",
        coverages: [expect.anything(), { assertedAt: null, expiresAt: null }],
      },
    });
    expect(commands[0].body).not.toHaveProperty("providerAuthorised");
    expect(commands[0].body).not.toHaveProperty("actorId");
    expect(commands[0].body).not.toHaveProperty("status");
    expect(commands[0].options?.credentials).toBe("same-origin");
    await screen.findByText(
      "Private catalogue draft saved. It has not changed the public listing.",
    );
  });

  it("requires a saved exact preview, an explicit finite permission and an authorisation choice", async () => {
    await openEditor();
    const user = userEvent.setup();
    fireEvent.click(
      screen.getByRole("button", { name: "Review saved public preview" }),
    );
    const submit = screen.getByRole("button", {
      name: "Submit permission and revision for review",
    });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(
      screen.getByLabelText("Permission to publish expires (your local time)"),
      { target: { value: "2027-02-01T12:00" } },
    );
    const checkbox = screen.getByRole("checkbox", {
      name: /I am authorised by this provider/,
    });
    checkbox.focus();
    await user.keyboard(" ");
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    await user.tab();
    expect(document.activeElement).toBe(submit);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(commands).toHaveLength(1));
    expect(commands[0].body).toMatchObject({
      offeringId: "offering-one",
      expectedEntryVersion: 0,
      expectedDraftVersion: 1,
      reviewedPublicContentHash: hash,
      providerAuthorised: true,
      termsVersion: "local-publication-1",
      validUntil: expect.any(String),
    });
    expect(commands[0].body).not.toHaveProperty("reviewerId");
    expect(commands[0].body).not.toHaveProperty("participantId");
  });

  it("preserves edits on conflict, focuses a readable error, and reuses the same retry key", async () => {
    postStatus = 409;
    await openEditor();
    fireEvent.change(screen.getByLabelText("Service title"), {
      target: { value: "My unsaved accessible service" },
    });
    const save = screen.getByRole("button", {
      name: "Save private catalogue draft",
    });
    fireEvent.click(save);
    const error = await screen.findByRole("alert");
    expect(error.textContent).toContain("Your edits are still here");
    expect(document.activeElement).toBe(error);
    expect(
      (screen.getByLabelText("Service title") as HTMLInputElement).value,
    ).toBe("My unsaved accessible service");
    await waitFor(() =>
      expect((save as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(save);
    await waitFor(() => expect(commands).toHaveLength(2));
    expect(commands[1].body.idempotencyKey).toBe(
      commands[0].body.idempotencyKey,
    );
    expect(commands[1].body).toEqual(commands[0].body);
  });

  it("replaces management pages instead of accumulating every provider service", async () => {
    render(<LocalCatalogueManagement mode="provider" />);
    await screen.findByRole("button", {
      name: `Edit catalogue details for ${content.title}`,
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Next catalogue page" }),
    );
    await screen.findByRole("heading", { name: "Second catalogue page" });
    expect(screen.queryByRole("heading", { name: content.title })).toBeNull();
    expect(
      within(
        screen.getByRole("list", { name: "Provider catalogue services" }),
      ).getAllByRole("listitem"),
    ).toHaveLength(1);
    const url = new URL(
      String(fetchMock.mock.calls.at(-1)?.[0]),
      "https://mapable.example",
    );
    expect(url.searchParams.get("organisationId")).toBe("org-one");
    expect(url.searchParams.get("cursor")).toBe("offering-one");
    expect(url.searchParams.get("limit")).toBe("20");
  });

  it("binds each catalogue cursor to the applied filter while a new choice is still unapplied", async () => {
    render(<LocalCatalogueManagement mode="provider" />);
    await screen.findByRole("button", {
      name: `Edit catalogue details for ${content.title}`,
    });
    const user = userEvent.setup();
    const select = screen.getByLabelText("Publication state filter");
    const latestQuery = () =>
      new URL(
        String(fetchMock.mock.calls.at(-1)?.[0]),
        "https://mapable.example",
      );
    await user.selectOptions(select, "PUBLISHED");
    await user.click(
      screen.getByRole("button", { name: "Next catalogue page" }),
    );
    await screen.findByRole("heading", { name: "Second catalogue page" });
    expect(latestQuery().searchParams.get("cursor")).toBe("offering-one");
    expect(latestQuery().searchParams.has("status")).toBe(false);
    expect(screen.getByText(/Results filter: All services/)).toBeTruthy();

    await user.click(
      screen.getByRole("button", { name: "Apply catalogue filter" }),
    );
    await screen.findByRole("heading", { name: content.title });
    expect(latestQuery().searchParams.get("status")).toBe("PUBLISHED");
    expect(latestQuery().searchParams.has("cursor")).toBe(false);
    await user.selectOptions(select, "SUSPENDED");
    await user.click(
      screen.getByRole("button", { name: "Next catalogue page" }),
    );
    await screen.findByRole("heading", { name: "Second catalogue page" });
    expect(latestQuery().searchParams.get("status")).toBe("PUBLISHED");
    expect(latestQuery().searchParams.get("cursor")).toBe("offering-one");
  });

  it("resets draft and applied catalogue filters when changing provider organisation", async () => {
    const originalApi = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, options) => {
      const url = new URL(String(input), "https://mapable.example");
      if (url.pathname.endsWith("/organisations"))
        return response({
          organisations: [
            { id: "org-one", name: "First synthetic provider" },
            { id: "org-two", name: "Second synthetic provider" },
          ],
          nextCursor: null,
          hasMore: false,
        });
      return originalApi(input, options);
    });
    render(<LocalCatalogueManagement mode="provider" />);
    await screen.findByRole("option", { name: "Second synthetic provider" });
    const user = userEvent.setup();
    const organisations = screen.getByLabelText("Provider organisation");
    await user.selectOptions(organisations, "org-one");
    await screen.findByRole("heading", { name: content.title });
    await user.selectOptions(
      screen.getByLabelText("Publication state filter"),
      "PUBLISHED",
    );
    await user.click(
      screen.getByRole("button", { name: "Apply catalogue filter" }),
    );
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Apply catalogue filter",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    await user.selectOptions(organisations, "org-two");
    await screen.findByRole("heading", { name: content.title });
    expect(
      (screen.getByLabelText("Publication state filter") as HTMLSelectElement)
        .value,
    ).toBe("");
    await user.click(
      screen.getByRole("button", { name: "Next catalogue page" }),
    );
    await screen.findByRole("heading", { name: "Second catalogue page" });
    const query = new URL(
      String(fetchMock.mock.calls.at(-1)?.[0]),
      "https://mapable.example",
    );
    expect(query.searchParams.get("organisationId")).toBe("org-two");
    expect(query.searchParams.has("status")).toBe(false);
    expect(query.searchParams.get("cursor")).toBe("offering-one");
  });

  it("does not abandon an unsaved draft when another page item is selected", async () => {
    await openEditor();
    fireEvent.change(screen.getByLabelText("Public service description"), {
      target: { value: "Keep this text for later." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Next catalogue page" }),
    );
    await screen.findByRole("button", {
      name: "Edit catalogue details for Second catalogue page",
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit catalogue details for Second catalogue page",
      }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "You have unsaved changes",
    );
    expect(
      (
        screen.getByLabelText(
          "Public service description",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Keep this text for later.");
  });

  it("retains unsaved private edits when publication is withdrawn", async () => {
    await openEditor();
    fireEvent.change(screen.getByLabelText("Public service description"), {
      target: { value: "Private work to finish later." },
    });
    fireEvent.change(screen.getByLabelText("Reason for withdrawal"), {
      target: { value: "Reviewing service coverage." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Withdraw this listing" }),
    );
    await screen.findByText(/Your unsaved private edits remain in this tab/);
    expect(commands).toHaveLength(1);
    expect(commands[0].url).toBe("/api/provider/local-catalogue/withdraw");
    expect(
      (
        screen.getByLabelText(
          "Public service description",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Private work to finish later.");
    expect(screen.getByText("There are unsaved changes.")).toBeTruthy();
  });

  it("requires each evidence association and an explicit review before operator approval", async () => {
    detail.pendingGrant = {
      id: "grant-one",
      revisionId: "revision-one",
      publicContentHash: hash,
      validUntil: "2027-02-01T00:00:00.000Z",
      content: {
        ...structuredClone(content),
        organisationName: "Synthetic provider",
      },
      assertions: [
        {
          id: "assertion-one",
          kind: "COMMUNICATION",
          featureKey: "aac",
          coverageId: "coverage-one",
          scopeLabel: "Parramatta community setting",
          basis: "EVIDENCE_REVIEWED",
          sourceEvidenceId: "evidence-one",
          source: {
            id: "evidence-one",
            source: "Synthetic scoped evidence",
            serviceType: "community access",
            geography: "Parramatta NSW",
            status: "verified",
            permittedPurposes: ["mapable_local_public_catalogue"],
            effectiveAt: "2026-12-14T00:00:00.000Z",
            expiresAt: "2027-01-14T00:00:00.000Z",
            localEvidenceVersion: 1,
          },
        },
      ],
    };
    await openEditor("reviewer");
    fireEvent.change(screen.getByLabelText("Review decision"), {
      target: { value: "APPROVED" },
    });
    fireEvent.change(screen.getByLabelText("Reason for this review decision"), {
      target: { value: "Synthetic service and evidence scope checked." },
    });
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I have reviewed this exact revision/,
      }),
    );
    const record = screen.getByRole("button", {
      name: "Record publication decision",
    });
    expect((record as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I have checked the source and exact scope/,
      }),
    );
    // Changing evidence review invalidates the final confirmation.
    expect(
      (
        screen.getByRole("checkbox", {
          name: /I have reviewed this exact revision/,
        }) as HTMLInputElement
      ).checked,
    ).toBe(false);
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I have reviewed this exact revision/,
      }),
    );
    fireEvent.click(record);
    await waitFor(() => expect(commands).toHaveLength(1));
    expect(commands[0].url).toBe("/api/admin/local-catalogue/decision");
    expect(commands[0].body).toMatchObject({
      revisionId: "revision-one",
      grantId: "grant-one",
      reviewedPublicContentHash: hash,
      outcome: "APPROVED",
      reviewedEvidenceAssertionIds: ["assertion-one"],
    });
    expect(commands[0].body).not.toHaveProperty("evidenceScopeReceipt");
    expect(commands[0].body).not.toHaveProperty("actorId");
  });
});
