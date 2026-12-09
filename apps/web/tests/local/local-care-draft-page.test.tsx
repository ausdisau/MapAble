import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CareBookingsPage from "@/app/care/bookings/page";
import CareRequestReviewPage from "@/app/care/requests/[careRequestId]/page";

const mocks = vi.hoisted(() => ({
  currentUser: vi.fn(),
  hasPermission: vi.fn(),
  findFirst: vi.fn(),
  findRequests: vi.fn(),
  findBookings: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  redirect: mocks.redirect,
}));
vi.mock("@/lib/auth/current-user", () => ({
  getCurrentUser: mocks.currentUser,
}));
vi.mock("@/lib/auth/permissions", () => ({
  hasPermission: mocks.hasPermission,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    careRequest: { findFirst: mocks.findFirst, findMany: mocks.findRequests },
    careBooking: { findMany: mocks.findBookings },
  },
}));

const actor = {
  id: "participant-1",
  primaryRole: "participant",
  roles: ["participant"],
};
const request = {
  id: "local_draft-1",
  participantId: actor.id,
  title: "Support with community activities",
  description: "I would like to attend a local group.",
  requestType: "community_access",
  status: "draft",
  suburb: "Parramatta",
  state: "NSW",
  assignedOrganisationId: null,
  bookingId: null,
  careBooking: null,
  intakeMetadata: {
    source: "mapable_local",
    version: 1,
    requestHash: "private-command-fingerprint-do-not-display",
    offering: { organisationName: "Test Service", title: "Community support" },
    searchCriteria: {
      serviceType: "community access",
      accessFeatures: ["step free"],
      communicationCapabilities: ["AAC"],
    },
  },
};

function page(id = request.id) {
  return CareRequestReviewPage({
    params: Promise.resolve({ careRequestId: id }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.currentUser.mockResolvedValue(actor);
  mocks.hasPermission.mockImplementation(
    (role: string, permission: string) =>
      role === "participant" && permission === "care:read:self",
  );
  mocks.findFirst.mockImplementation(
    async ({ where }: { where: { id: string; participantId: string } }) =>
      where.id === request.id && where.participantId === request.participantId
        ? request
        : null,
  );
  mocks.findBookings.mockResolvedValue([]);
  mocks.findRequests.mockResolvedValue([]);
});

afterEach(() => vi.unstubAllEnvs());

describe("private Care draft retrieval", () => {
  it("reads only the session participant's request and remains available with Local disabled", async () => {
    vi.stubEnv("MAPABLE_LOCAL_ENABLED", "false");
    vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "false");
    const html = renderToStaticMarkup(await page());
    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: request.id, participantId: actor.id },
      }),
    );
    expect(html).toContain(
      "This draft has not been sent to a provider or booked.",
    );
    expect(html).toContain("Your search requirements");
    expect(html).toContain("step free");
    expect(html).toContain("Communication:");
    expect(html).not.toContain("private-command-fingerprint-do-not-display");
  });

  it("does not reveal another participant's request", async () => {
    mocks.currentUser.mockResolvedValue({ ...actor, id: "participant-2" });
    await expect(page()).rejects.toThrow("NOT_FOUND");
    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: request.id, participantId: "participant-2" },
      }),
    );
  });

  it("returns not found for an absent request without a different disclosure response", async () => {
    await expect(page("missing-request")).rejects.toThrow("NOT_FOUND");
  });

  it("redirects an unauthenticated person to a fixed local callback before reading data", async () => {
    mocks.currentUser.mockResolvedValue(null);
    await expect(page()).rejects.toThrow("REDIRECT:");
    const destination = mocks.redirect.mock.calls[0][0] as string;
    const url = new URL(destination, "https://mapable.example");
    expect(url.origin).toBe("https://mapable.example");
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("callbackUrl")).toBe(
      `/care/requests/${request.id}`,
    );
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });

  it("requires self-read permission and honours a participant's assigned role", async () => {
    mocks.currentUser.mockResolvedValue({
      ...actor,
      primaryRole: "support_worker",
      roles: [],
    });
    await expect(page()).rejects.toThrow("NOT_FOUND");
    expect(mocks.findFirst).not.toHaveBeenCalled();
    mocks.currentUser.mockResolvedValue({
      ...actor,
      primaryRole: "support_worker",
      roles: ["participant"],
    });
    const html = renderToStaticMarkup(await page());
    expect(html).toContain(request.title);
    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: request.id, participantId: actor.id },
      }),
    );
  });

  it("escapes participant and supplier text and omits internal metadata", async () => {
    mocks.findFirst.mockResolvedValue({
      ...request,
      title: '<script>alert("title")</script>',
      description: '<img src="x" onerror="alert(1)">',
      intakeMetadata: {
        ...request.intakeMetadata,
        offering: { organisationName: "<Provider>", title: "<Support>" },
      },
    });
    const html = renderToStaticMarkup(await page());
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;img");
    expect(html).toContain("&lt;Provider&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain('<img src="x"');
    expect(html).not.toContain("private-command-fingerprint-do-not-display");
  });

  it.each([
    ["legacy draft", { intakeMetadata: null }],
    ["assigned draft", { assignedOrganisationId: "supplier-1" }],
    ["generic booking", { bookingId: "booking-1" }],
    ["care booking", { careBooking: { id: "care-booking-1" } }],
    ["progressed request", { status: "submitted" }],
  ] as const)(
    "does not claim a %s is an unsent private Local draft",
    async (_label, overrides) => {
      mocks.findFirst.mockResolvedValue({ ...request, ...overrides });
      const html = renderToStaticMarkup(await page());
      expect(html).not.toContain(
        "This draft has not been sent to a provider or booked.",
      );
      expect(html).toContain("Your saved request details.");
    },
  );

  it("links saved drafts to the read page separately from pending bookings", async () => {
    mocks.findRequests.mockImplementation(
      async ({ where }: { where: { status: unknown } }) =>
        where.status === "draft"
          ? [{ id: request.id, title: request.title, status: "draft" }]
          : [
              {
                id: "pending-1",
                title: "A submitted request",
                status: "submitted",
                assignedOrganisation: null,
              },
            ],
    );
    const html = renderToStaticMarkup(await CareBookingsPage());
    expect(html).toContain("Saved drafts");
    expect(html).toContain(`href="/care/requests/${request.id}"`);
    expect(html).toContain("Requests in progress");
    expect(html).toContain('href="/dashboard/care/pending-1"');
    expect(mocks.findRequests).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { participantId: actor.id, status: "draft", careBooking: null },
        take: 50,
      }),
    );
    for (const [query] of mocks.findRequests.mock.calls)
      expect(query.where.participantId).toBe(actor.id);
    expect(html).not.toContain("No bookings yet.");
  });
});
