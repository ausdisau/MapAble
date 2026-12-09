import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as accept } from "@/app/api/care/requests/[careRequestId]/accept/route";
import { POST as decline } from "@/app/api/care/requests/[careRequestId]/decline/route";
import { CareAccessError } from "@/lib/care/access-control";
import {
  providerAcceptCareRequest,
  providerDeclineCareRequest,
} from "@/lib/care/care-request-service";

const mocks = vi.hoisted(() => ({
  permission: vi.fn(),
  organisationIds: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  audit: vi.fn(),
  notify: vi.fn(),
  booking: vi.fn(),
}));
vi.mock("@/lib/api/auth-handler", () => ({
  requireApiPermission: mocks.permission,
}));
vi.mock("@/lib/api/organisation-scope", () => ({
  getUserOrganisationIds: mocks.organisationIds,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    careRequest: { findUnique: mocks.findUnique, update: mocks.update },
  },
}));
vi.mock("@/lib/audit/audit-event-service", () => ({
  createAuditEvent: mocks.audit,
}));
vi.mock("@/lib/notifications/notification-service", () => ({
  notifyUser: mocks.notify,
}));
vi.mock("@/lib/bookings/timeline-service", () => ({
  recordBookingTimelineEvent: vi.fn(),
}));
vi.mock("@/lib/calendar/calendar-service", () => ({
  syncCalendarForCareRequest: vi.fn(),
}));
vi.mock("@/lib/consent/consent-service", () => ({ checkConsent: vi.fn() }));
vi.mock("@/lib/onboarding/provider-service-ready", () => ({
  assertProviderReadyToServe: vi.fn(),
}));
vi.mock("@/lib/care/care-booking-service", () => ({
  createCareBookingFromRequest: mocks.booking,
}));

// Actual route, visibility authority and provider domain commands run together.
const provider = {
  id: "provider-user",
  primaryRole: "provider_admin",
  roles: ["provider_admin"],
};
const localRequest = {
  id: "local_private-draft",
  participantId: "participant-owner",
  assignedOrganisationId: null as string | null,
  status: "draft",
  bookingId: null,
  title: "Private support draft",
  description: "Private support narrative",
  intakeMetadata: { source: "mapable_local", version: 1 } as unknown,
};
let storedRequest = { ...localRequest };

function useRequest(patch: Partial<typeof localRequest>) {
  storedRequest = { ...localRequest, ...patch };
  mocks.findUnique.mockResolvedValue(storedRequest);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.permission.mockResolvedValue(provider);
  mocks.organisationIds.mockResolvedValue(["provider-org"]);
  useRequest({});
  mocks.update.mockImplementation(async ({ data }) => ({
    ...storedRequest,
    ...data,
  }));
  mocks.audit.mockResolvedValue(undefined);
  mocks.notify.mockResolvedValue(undefined);
  mocks.booking.mockResolvedValue({ id: "care-booking" });
});

describe.each([
  { name: "accept", route: accept, status: "confirmed" },
  { name: "decline", route: decline, status: "cancelled" },
])("Local provider $name action", ({ name, route, status }) => {
  function act() {
    return route(
      new Request(
        `https://mapable.example/api/care/requests/${localRequest.id}/${name}`,
        { method: "POST" },
      ),
      {
        params: Promise.resolve({ careRequestId: localRequest.id }),
      },
    );
  }

  it("denies an unrelated provider before mutation or returning a private draft", async () => {
    const response = await act();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
    expect(mocks.permission).toHaveBeenCalledWith("care:manage:org");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.booking).not.toHaveBeenCalled();
  });

  it("denies a provider outside the assigned organisation", async () => {
    useRequest({ assignedOrganisationId: "another-org" });
    expect((await act()).status).toBe(404);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("preserves provider actions for the assigned organisation", async () => {
    useRequest({
      assignedOrganisationId: "provider-org",
      status: "awaiting_provider_response",
    });
    const response = await act();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      request: { ...storedRequest, status },
    });
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: localRequest.id, assignedOrganisationId: "provider-org" },
      data: { status },
    });
  });

  it("does not let staff bypass the unassigned Local handoff invariant", async () => {
    mocks.permission.mockResolvedValue({
      id: "staff",
      primaryRole: "mapable_admin",
      roles: ["mapable_admin"],
    });
    const response = await act();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("protects unknown Local metadata versions", async () => {
    useRequest({ intakeMetadata: { source: "mapable_local", version: 99 } });
    expect((await act()).status).toBe(404);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("preserves existing non-Local provider action behavior", async () => {
    useRequest({ intakeMetadata: null });
    const response = await act();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      request: { ...storedRequest, status },
    });
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: localRequest.id },
      data: { status },
    });
  });

  it("returns the same not-found response for an absent request", async () => {
    mocks.findUnique.mockResolvedValue(null);
    const response = await act();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("preserves the permission gate before database work", async () => {
    mocks.permission.mockResolvedValue(
      Response.json({ error: "Forbidden" }, { status: 403 }),
    );
    expect((await act()).status).toBe(403);
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("fails closed when organisation authority is unavailable", async () => {
    useRequest({ assignedOrganisationId: "provider-org" });
    mocks.organisationIds.mockRejectedValue(
      new Error("Membership unavailable"),
    );
    expect((await act()).status).toBe(404);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("provider command Local handoff invariant", () => {
  it.each([
    {
      actor: localRequest.participantId,
      metadata: { source: "mapable_local", version: 1 },
    },
    {
      actor: "mapable-admin",
      metadata: { source: "mapable_local", version: 99 },
    },
    { actor: "internal-caller", metadata: { source: "mapable_local" } },
  ])(
    "rejects direct accept by $actor before any mutation",
    async ({ actor, metadata }) => {
      useRequest({ intakeMetadata: metadata });
      await expect(
        providerAcceptCareRequest(localRequest.id, actor),
      ).rejects.toBeInstanceOf(CareAccessError);
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.audit).not.toHaveBeenCalled();
      expect(mocks.notify).not.toHaveBeenCalled();
      expect(mocks.booking).not.toHaveBeenCalled();
    },
  );

  it.each([1, 99])(
    "rejects direct decline of an unassigned Local version %s",
    async (version) => {
      useRequest({ intakeMetadata: { source: "mapable_local", version } });
      await expect(
        providerDeclineCareRequest(localRequest.id),
      ).rejects.toBeInstanceOf(CareAccessError);
      expect(mocks.update).not.toHaveBeenCalled();
    },
  );

  it("preserves the existing assigned-organisation check inside accept", async () => {
    useRequest({ assignedOrganisationId: "another-org" });
    await expect(
      providerAcceptCareRequest(localRequest.id, provider.id, ["provider-org"]),
    ).rejects.toThrow("ORG_ACCESS_DENIED");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
