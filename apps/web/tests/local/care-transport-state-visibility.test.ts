import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/orchestration/care-transport/[careRequestId]/route";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  organisationIds: vi.fn(),
  findUnique: vi.fn(),
  state: vi.fn(),
}));

vi.mock("@/lib/api/auth-handler", () => ({ requireApiSession: mocks.session }));
vi.mock("@/lib/api/organisation-scope", () => ({
  getUserOrganisationIds: mocks.organisationIds,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { careRequest: { findUnique: mocks.findUnique } },
}));
vi.mock("@/lib/orchestration/care-transport-orchestrator", () => ({
  getUnifiedCareTransportState: mocks.state,
}));

// Exercise the real Care visibility helper, including organisation membership.
const provider = {
  id: "provider-user",
  primaryRole: "provider_admin",
  roles: ["provider_admin"],
};
const requestId = "local_private-draft";
const localAccessSubject = {
  participantId: "participant-owner",
  assignedOrganisationId: null,
  intakeMetadata: { source: "mapable_local", version: 1 },
};
const state = {
  careRequestId: requestId,
  transportBookingId: null,
  transportStatus: null,
  careRequestStatus: "draft",
  pickupWindowStart: null,
  linked: false,
};

function readState() {
  return GET(
    new Request("https://mapable.example/api/orchestration/care-transport"),
    {
      params: Promise.resolve({ careRequestId: requestId }),
    },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue(provider);
  mocks.organisationIds.mockResolvedValue(["provider-org"]);
  mocks.findUnique.mockResolvedValue(localAccessSubject);
  mocks.state.mockResolvedValue(state);
});

describe("Local-origin Care transport state visibility", () => {
  it("denies an unrelated provider before reading status or transport state", async () => {
    const response = await readState();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { id: requestId },
      select: {
        participantId: true,
        assignedOrganisationId: true,
        intakeMetadata: true,
      },
    });
    expect(mocks.state).not.toHaveBeenCalled();
    expect(mocks.organisationIds).not.toHaveBeenCalled();
  });

  it("allows the participant owner to read their state", async () => {
    mocks.session.mockResolvedValue({
      id: localAccessSubject.participantId,
      primaryRole: "participant",
      roles: ["participant"],
    });
    const response = await readState();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state });
    expect(mocks.state).toHaveBeenCalledWith(requestId);
    expect(mocks.organisationIds).not.toHaveBeenCalled();
  });

  it("allows authorised MapAble staff", async () => {
    mocks.session.mockResolvedValue({
      id: "mapable-staff",
      primaryRole: "mapable_admin",
      roles: ["mapable_admin"],
    });
    expect((await readState()).status).toBe(200);
    expect(mocks.state).toHaveBeenCalledWith(requestId);
  });

  it("allows a provider from the assigned organisation", async () => {
    mocks.findUnique.mockResolvedValue({
      ...localAccessSubject,
      assignedOrganisationId: "provider-org",
    });
    expect((await readState()).status).toBe(200);
    expect(mocks.organisationIds).toHaveBeenCalledWith(provider.id);
    expect(mocks.state).toHaveBeenCalledWith(requestId);
  });

  it("denies a provider from a different organisation", async () => {
    mocks.findUnique.mockResolvedValue({
      ...localAccessSubject,
      assignedOrganisationId: "another-org",
    });
    const response = await readState();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
    expect(mocks.state).not.toHaveBeenCalled();
  });

  it("fails closed when organisation authority cannot be established", async () => {
    mocks.findUnique.mockResolvedValue({
      ...localAccessSubject,
      assignedOrganisationId: "provider-org",
    });
    mocks.organisationIds.mockRejectedValue(
      new Error("Membership unavailable"),
    );
    expect((await readState()).status).toBe(404);
    expect(mocks.state).not.toHaveBeenCalled();
  });

  it("protects Local source even with an unknown metadata version", async () => {
    mocks.findUnique.mockResolvedValue({
      ...localAccessSubject,
      intakeMetadata: { source: "mapable_local", version: 99 },
    });
    expect((await readState()).status).toBe(404);
    expect(mocks.state).not.toHaveBeenCalled();
  });

  it.each([null, { source: "care_intake", version: 1 }])(
    "preserves existing non-Local state access for %j",
    async (intakeMetadata) => {
      mocks.findUnique.mockResolvedValue({
        ...localAccessSubject,
        intakeMetadata,
      });
      const response = await readState();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ state });
      expect(mocks.state).toHaveBeenCalledWith(requestId);
      expect(mocks.organisationIds).not.toHaveBeenCalled();
    },
  );

  it("returns the same generic not-found response for an absent request", async () => {
    mocks.findUnique.mockResolvedValue(null);
    const response = await readState();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
    expect(mocks.state).not.toHaveBeenCalled();
  });

  it("requires a session before any request or state lookup", async () => {
    mocks.session.mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    expect((await readState()).status).toBe(401);
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.state).not.toHaveBeenCalled();
  });
});
