// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocalDiscovery } from "@/components/local/LocalDiscovery";
import type { LocalOffering } from "@/lib/local/contracts";

const offering: LocalOffering = {
  offeringId: "offering-1",
  organisationId: "org-1",
  organisationName: "Test Community Support",
  title: "Help with community activities",
  description: "Provider-supplied description for the test service.",
  serviceType: "community_access",
  serviceAreas: ["Parramatta"],
  deliveryModes: ["In person"],
  accessFeatures: ["step free", "accessible toilet"],
  communicationCapabilities: ["AAC"],
  evidence: { status: "declared", expiresAt: null },
  provenance: {
    source: "provider_service_catalogue",
    sourceId: "offering-1",
    publication: "approved_for_local",
  },
  freshness: { updatedAt: "2026-12-09T00:00:00.000Z" },
  availability: "unknown",
  action: "review_private_care_draft",
};

function searchResponse(
  results: LocalOffering[] = [offering],
  requestsEnabled = true,
) {
  return new Response(
    JSON.stringify({
      results,
      nextCursor: null,
      hasMore: false,
      requestsEnabled,
    }),
    { status: 200 },
  );
}

const fetchMock = vi.fn<typeof fetch>();

async function findServices() {
  fireEvent.change(screen.getByLabelText("Town or suburb"), {
    target: { value: "Parramatta" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Find local services" }));
  await screen.findByRole("heading", { name: offering.title });
}

async function prepareDraft() {
  await findServices();
  fireEvent.click(
    screen.getByRole("button", { name: /review a private draft for/i }),
  );
  fireEvent.change(screen.getByLabelText("What support would you like?"), {
    target: { value: "I would like support getting to a community activity." },
  });
  fireEvent.click(
    screen.getByRole("checkbox", { name: /i have reviewed these details/i }),
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  fetchMock.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MapAble Local participant journey", () => {
  it("supports a keyboard search and preserves all entered requirement filters", async () => {
    fetchMock.mockResolvedValue(searchResponse());
    const user = userEvent.setup();
    render(<LocalDiscovery requestsEnabled />);

    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByLabelText("Town or suburb"),
    );
    await user.type(screen.getByLabelText("Town or suburb"), "Parramatta");
    await user.type(
      screen.getByLabelText("Required access features"),
      "step free, accessible toilet",
    );
    await user.type(
      screen.getByLabelText("Required communication support"),
      "AAC",
    );
    screen.getByRole("button", { name: "Find local services" }).focus();
    await user.keyboard("{Enter}");

    await screen.findByRole("heading", { name: offering.title });
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Services for Parramatta" }),
    );
    const url = new URL(
      String(fetchMock.mock.calls[0][0]),
      "https://mapable.example",
    );
    expect(url.searchParams.getAll("accessFeatures")).toEqual([
      "step free",
      "accessible toilet",
    ]);
    expect(url.searchParams.getAll("communicationCapabilities")).toEqual([
      "AAC",
    ]);
    expect(screen.getByText("Not confirmed")).toBeTruthy();
    expect(
      screen.getByRole("list", { name: "Local support services" }),
    ).toBeTruthy();
  });

  it("makes unavailable search and no-match states recoverable without asserting no support exists", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    fetchMock.mockResolvedValueOnce(searchResponse([]));
    render(<LocalDiscovery requestsEnabled />);
    fireEvent.change(screen.getByLabelText("Town or suburb"), {
      target: { value: "Parramatta" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Find local services" }),
    );
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Your search details are still here"),
    );
    expect(
      (screen.getByLabelText("Town or suburb") as HTMLInputElement).value,
    ).toBe("Parramatta");
    fireEvent.click(
      screen.getByRole("button", { name: "Find local services" }),
    );
    expect(
      await screen.findByText(
        /an empty list does not mean that support is unavailable/i,
      ),
    ).toBeTruthy();
  });

  it("requires review and guards repeated save clicks while keeping the draft private", async () => {
    let resolveSave!: (response: Response) => void;
    fetchMock.mockResolvedValueOnce(searchResponse());
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveSave = resolve;
        }),
    );
    render(<LocalDiscovery requestsEnabled />);
    await findServices();
    fireEvent.click(
      screen.getByRole("button", { name: /review a private draft for/i }),
    );
    const saveButton = screen.getByRole("button", {
      name: "Save private draft",
    }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("What support would you like?"), {
      target: { value: "Support attending a community activity." },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i have reviewed these details/i }),
    );
    const form = saveButton.closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const payload = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(payload).toMatchObject({
      offeringId: "offering-1",
      offeringUpdatedAt: offering.freshness.updatedAt,
      reviewed: true,
      suburb: "parramatta",
      searchCriteria: { accessFeatures: [], communicationCapabilities: [] },
    });
    expect(payload).not.toHaveProperty("participantId");
    expect(payload).not.toHaveProperty("assignedOrganisationId");
    expect(payload.idempotencyKey).toMatch(/^[a-f0-9-]{36}$/);
    await act(async () => {
      resolveSave(
        new Response(
          JSON.stringify({
            request: { id: "draft-1", status: "draft" },
            created: true,
          }),
          { status: 201 },
        ),
      );
    });
    expect(
      await screen.findByRole("heading", {
        name: "Your private draft is saved",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(/no provider has received this draft/i),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "View my saved draft" })
        .getAttribute("href"),
    ).toBe("/care/requests/draft-1");
  });

  it("keeps entered text and the retry key when sign-in is required", async () => {
    fetchMock.mockResolvedValueOnce(searchResponse());
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Sign in required" }), {
        status: 401,
      }),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          request: { id: "draft-1", status: "draft" },
          created: true,
        }),
        { status: 201 },
      ),
    );
    render(<LocalDiscovery requestsEnabled />);
    await prepareDraft();
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    const signIn = await screen.findByRole("link", {
      name: "Sign in (opens a new tab)",
    });
    expect(signIn.getAttribute("href")).toBe("/login?callbackUrl=%2Flocal");
    expect(signIn.getAttribute("target")).toBe("_blank");
    expect(
      (
        screen.getByLabelText(
          "What support would you like?",
        ) as HTMLTextAreaElement
      ).value,
    ).toContain("community activity");
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Save private draft",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByRole("heading", { name: "Your private draft is saved" });
    const first = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    const retry = JSON.parse(String(fetchMock.mock.calls[2][1]?.body));
    expect(retry.idempotencyKey).toBe(first.idempotencyKey);
    expect(retry).toEqual(first);
  });

  it("reports an origin denial without blaming the account or losing the draft", async () => {
    fetchMock.mockResolvedValueOnce(searchResponse());
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "ORIGIN_DENIED" }), {
        status: 403,
      }),
    );
    render(<LocalDiscovery requestsEnabled />);
    await prepareDraft();
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Saving is unavailable from this address"),
    );
    expect(
      screen.queryByText(/this account cannot save this request/i),
    ).toBeNull();
    expect(
      (
        screen.getByLabelText(
          "What support would you like?",
        ) as HTMLTextAreaElement
      ).value,
    ).toContain("community activity");
  });

  it("requires fresh review when the selected offering has changed and preserves the participant's text", async () => {
    fetchMock.mockResolvedValueOnce(searchResponse());
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "OFFERING_CHANGED" }), {
        status: 409,
      }),
    );
    render(<LocalDiscovery requestsEnabled />);
    await prepareDraft();
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    expect(
      await screen.findByText(/this service has updated its details/i),
    ).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "Save private draft",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (
        screen.getByLabelText(
          "What support would you like?",
        ) as HTMLTextAreaElement
      ).value,
    ).toContain("community activity");
  });

  it("includes the reviewed required features and support type in the private draft command", async () => {
    fetchMock.mockResolvedValueOnce(searchResponse());
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          request: { id: "draft-1", status: "draft" },
          created: true,
        }),
        { status: 201 },
      ),
    );
    render(<LocalDiscovery requestsEnabled />);
    fireEvent.change(screen.getByLabelText("Type of support (optional)"), {
      target: { value: "Community_Access" },
    });
    fireEvent.change(screen.getByLabelText("Required access features"), {
      target: { value: "step_free, accessible toilet" },
    });
    fireEvent.change(screen.getByLabelText("Required communication support"), {
      target: { value: "AAC" },
    });
    await prepareDraft();
    const review = screen.getByRole("region", {
      name: "Your search requirements",
    });
    expect(within(review).getByText("community access")).toBeTruthy();
    expect(
      within(review).getByText("accessible toilet, step free"),
    ).toBeTruthy();
    expect(within(review).getByText("aac")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByRole("heading", { name: "Your private draft is saved" });
    const command = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(command.searchCriteria).toEqual({
      serviceType: "community access",
      accessFeatures: ["accessible toilet", "step free"],
      communicationCapabilities: ["aac"],
    });
  });

  it("reuses the attempted payload's key after an uncertain response and returning to the same service", async () => {
    fetchMock.mockResolvedValueOnce(searchResponse());
    fetchMock.mockRejectedValueOnce(new Error("response lost"));
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          request: { id: "draft-1", status: "draft" },
          created: false,
        }),
        { status: 200 },
      ),
    );
    render(<LocalDiscovery requestsEnabled />);
    await prepareDraft();
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByText(/we could not confirm that your draft was saved/i);
    fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
    fireEvent.click(
      screen.getByRole("button", { name: /review a private draft for/i }),
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i have reviewed these details/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByRole("heading", { name: "Your private draft is saved" });
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual(
      JSON.parse(String(fetchMock.mock.calls[1][1]?.body)),
    );
  });

  it("retains keys for original and edited payloads when an edit is undone", async () => {
    fetchMock.mockResolvedValueOnce(searchResponse());
    fetchMock.mockRejectedValueOnce(new Error("response lost"));
    fetchMock.mockRejectedValueOnce(new Error("response lost"));
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          request: { id: "draft-1", status: "draft" },
          created: false,
        }),
        { status: 200 },
      ),
    );
    render(<LocalDiscovery requestsEnabled />);
    await prepareDraft();
    const original = (
      screen.getByLabelText(
        "What support would you like?",
      ) as HTMLTextAreaElement
    ).value;
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByText(/we could not confirm that your draft was saved/i);
    fireEvent.change(screen.getByLabelText("What support would you like?"), {
      target: { value: "A materially different support request." },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i have reviewed these details/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByText(/we could not confirm that your draft was saved/i);
    fireEvent.change(screen.getByLabelText("What support would you like?"), {
      target: { value: original },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i have reviewed these details/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByRole("heading", { name: "Your private draft is saved" });
    const first = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    const edited = JSON.parse(String(fetchMock.mock.calls[2][1]?.body));
    const restored = JSON.parse(String(fetchMock.mock.calls[3][1]?.body));
    expect(edited.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(restored).toEqual(first);
  });

  it("links to an already progressed request and does not retry that payload with a new key", async () => {
    fetchMock.mockResolvedValueOnce(searchResponse());
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "REQUEST_ALREADY_PROGRESSING",
          existingRequestId: "existing-1",
        }),
        { status: 409 },
      ),
    );
    render(<LocalDiscovery requestsEnabled />);
    await prepareDraft();
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    const existingLink = await screen.findByRole("link", {
      name: "Review my existing Care request",
    });
    expect(existingLink.getAttribute("href")).toBe("/care/requests/existing-1");
    fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
    fireEvent.click(
      screen.getByRole("button", { name: /review a private draft for/i }),
    );
    const save = screen.getByRole("button", {
      name: "Save private draft",
    }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.submit(save.closest("form")!);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      screen
        .getByRole("link", { name: "Review my existing Care request" })
        .getAttribute("href"),
    ).toBe("/care/requests/existing-1");
  });

  it("allows a fresh review after revised filters return a previously unavailable offering revision", async () => {
    fetchMock.mockResolvedValueOnce(searchResponse());
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "OFFERING_UNAVAILABLE" }), {
        status: 404,
      }),
    );
    fetchMock.mockResolvedValueOnce(
      searchResponse([
        {
          ...offering,
          evidence: {
            status: "expired",
            expiresAt: "2026-12-08T00:00:00.000Z",
          },
        },
      ]),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          request: { id: "draft-2", status: "draft" },
          created: true,
        }),
        { status: 201 },
      ),
    );
    render(<LocalDiscovery requestsEnabled />);
    fireEvent.change(screen.getByLabelText("Required access features"), {
      target: { value: "step_free" },
    });
    await prepareDraft();
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByText(/return to the results and search again/i);

    fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
    fireEvent.click(
      screen.getByRole("button", { name: /review a private draft for/i }),
    );
    expect(
      (
        screen.getByRole("button", {
          name: "Save private draft",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
    fireEvent.change(screen.getByLabelText("Required access features"), {
      target: { value: "" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Find local services" }),
    );
    await screen.findByText(/supporting information has expired/i);
    fireEvent.click(
      screen.getByRole("button", { name: /review a private draft for/i }),
    );

    const confirmation = screen.getByRole("checkbox", {
      name: /i have reviewed these details/i,
    }) as HTMLInputElement;
    expect(confirmation.disabled).toBe(false);
    expect(confirmation.checked).toBe(false);
    expect(
      (
        screen.getByRole("button", {
          name: "Save private draft",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (
        screen.getByLabelText(
          "What support would you like?",
        ) as HTMLTextAreaElement
      ).value,
    ).toContain("community activity");
    fireEvent.click(confirmation);
    fireEvent.click(screen.getByRole("button", { name: "Save private draft" }));
    await screen.findByRole("heading", { name: "Your private draft is saved" });
    const first = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    const revised = JSON.parse(String(fetchMock.mock.calls[3][1]?.body));
    expect(revised.searchCriteria.accessFeatures).toEqual([]);
    expect(revised.offeringUpdatedAt).toBe(first.offeringUpdatedAt);
    expect(revised.idempotencyKey).not.toBe(first.idempotencyKey);
  });

  it("does not offer private draft actions when the response disables that capability", async () => {
    fetchMock.mockResolvedValueOnce(searchResponse([offering], false));
    render(<LocalDiscovery requestsEnabled />);
    await findServices();
    expect(
      screen.queryByRole("button", { name: /review a private draft/i }),
    ).toBeNull();
    expect(
      screen.getByText("Private support drafts are not available here yet."),
    ).toBeTruthy();
  });
});
