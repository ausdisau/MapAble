import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/booking-graph/validate/route";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  organisationIds: vi.fn(),
  findUnique: vi.fn(),
  timing: vi.fn(),
  graph: vi.fn(),
}));
vi.mock("@/lib/api/auth-handler", () => ({ requireApiSession: mocks.session }));
vi.mock("@/lib/api/organisation-scope", () => ({
  getUserOrganisationIds: mocks.organisationIds,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { careRequest: { findUnique: mocks.findUnique } },
}));
vi.mock("@/lib/bookings/graph/timing-validator", () => ({
  validateCareRequestTiming: mocks.timing,
}));
vi.mock("@/lib/bookings/graph/graph-builder", () => ({
  buildBookingGraphForCareRequest: mocks.graph,
}));

const provider = {
  id: "provider-user",
  primaryRole: "provider_admin",
  roles: ["provider_admin"],
};
const requestId = "local_private-draft";
const localSubject = {
  participantId: "participant-owner",
  assignedOrganisationId: null,
  intakeMetadata: { source: "mapable_local", version: 1 },
};
const validation = {
  valid: true,
  issues: [],
  reliabilitySummary: "Timing looks consistent based on current bookings.",
};
const graph = { nodes: [], edges: [] };

function validate(
  body: unknown = { careRequestId: requestId, buildGraph: true },
) {
  return POST(
    new Request("https://mapable.example/api/booking-graph/validate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue(provider);
  mocks.organisationIds.mockResolvedValue(["provider-org"]);
  mocks.findUnique.mockResolvedValue(localSubject);
  mocks.timing.mockResolvedValue(validation);
  mocks.graph.mockResolvedValue(graph);
});

describe("Local booking graph visibility", () => {
  it("denies an unassigned private draft before timing reads or graph writes", async () => {
    const response = await validate();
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
    expect(mocks.timing).not.toHaveBeenCalled();
    expect(mocks.graph).not.toHaveBeenCalled();
  });

  it("allows the participant owner", async () => {
    mocks.session.mockResolvedValue({
      id: localSubject.participantId,
      primaryRole: "participant",
      roles: ["participant"],
    });
    const response = await validate();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ validation, graph });
    expect(mocks.timing).toHaveBeenCalledWith(requestId);
    expect(mocks.graph).toHaveBeenCalledWith(requestId);
  });

  it("allows authorised MapAble staff", async () => {
    mocks.session.mockResolvedValue({
      id: "mapable-staff",
      primaryRole: "mapable_admin",
      roles: ["mapable_admin"],
    });
    expect((await validate()).status).toBe(200);
  });

  it("allows a provider from the assigned organisation", async () => {
    mocks.findUnique.mockResolvedValue({
      ...localSubject,
      assignedOrganisationId: "provider-org",
    });
    expect((await validate()).status).toBe(200);
    expect(mocks.organisationIds).toHaveBeenCalledWith(provider.id);
  });

  it("denies a provider from another organisation", async () => {
    mocks.findUnique.mockResolvedValue({
      ...localSubject,
      assignedOrganisationId: "another-org",
    });
    expect((await validate()).status).toBe(404);
    expect(mocks.timing).not.toHaveBeenCalled();
    expect(mocks.graph).not.toHaveBeenCalled();
  });

  it("protects Local source even without a recognised metadata version", async () => {
    mocks.findUnique.mockResolvedValue({
      ...localSubject,
      intakeMetadata: { source: "mapable_local" },
    });
    expect((await validate()).status).toBe(404);
    expect(mocks.timing).not.toHaveBeenCalled();
    expect(mocks.graph).not.toHaveBeenCalled();
  });

  it("preserves existing non-Local timing-only behavior", async () => {
    mocks.findUnique.mockResolvedValue({
      ...localSubject,
      intakeMetadata: null,
    });
    const response = await validate({ careRequestId: requestId });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ validation, graph: null });
    expect(mocks.graph).not.toHaveBeenCalled();
  });

  it("returns the same generic not-found response for an absent request", async () => {
    mocks.findUnique.mockResolvedValue(null);
    const response = await validate();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
    expect(mocks.timing).not.toHaveBeenCalled();
    expect(mocks.graph).not.toHaveBeenCalled();
  });

  it("validates the body before looking up a request", async () => {
    expect((await validate({ careRequestId: "" })).status).toBe(400);
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.graph).not.toHaveBeenCalled();
  });

  it("requires a session before any lookup or graph writes", async () => {
    mocks.session.mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    expect((await validate()).status).toBe(401);
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.timing).not.toHaveBeenCalled();
    expect(mocks.graph).not.toHaveBeenCalled();
  });
});
