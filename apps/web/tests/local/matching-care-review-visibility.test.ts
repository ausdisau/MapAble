import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/matching/care/[careRequestId]/review/route";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  organisationIds: vi.fn(),
  findUnique: vi.fn(),
  matchRun: vi.fn(),
}));

vi.mock("@/lib/api/auth-handler", () => ({ requireApiSession: mocks.session }));
vi.mock("@/lib/api/organisation-scope", () => ({
  getUserOrganisationIds: mocks.organisationIds,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { careRequest: { findUnique: mocks.findUnique } },
}));
vi.mock("@/lib/matching/matching-service", () => ({
  getLatestMatchRunForCareRequest: mocks.matchRun,
}));

// Keep the actual Care visibility authority and role checks in these tests.
const coordinator = {
  id: "unrelated-coordinator",
  primaryRole: "support_coordinator",
  roles: ["support_coordinator"],
};
const localRequest = {
  id: "local_private-draft",
  participantId: "participant-owner",
  assignedOrganisationId: null,
  status: "draft",
  title: "Private support draft",
  description: "Private support narrative",
  intakeMetadata: { source: "mapable_local", version: 1 },
};
const run = { id: "match-run", candidates: [] };

function review() {
  return GET(new Request("https://mapable.example/api/matching/care/review"), {
    params: Promise.resolve({ careRequestId: localRequest.id }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue(coordinator);
  mocks.organisationIds.mockResolvedValue(["coordinator-org"]);
  mocks.findUnique.mockResolvedValue(localRequest);
  mocks.matchRun.mockResolvedValue(run);
});

describe("Local-origin matching review visibility", () => {
  it.each(["draft", "submitted", "matched"])(
    "denies an unrelated coordinator before reading any match run at status %s",
    async (status) => {
      mocks.findUnique.mockResolvedValue({ ...localRequest, status });
      const response = await review();
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "Not found" });
      expect(mocks.matchRun).not.toHaveBeenCalled();
      expect(mocks.organisationIds).not.toHaveBeenCalled();
    },
  );

  it("allows the participant owner", async () => {
    mocks.session.mockResolvedValue({
      id: localRequest.participantId,
      primaryRole: "participant",
      roles: ["participant"],
    });
    const response = await review();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ run, careRequest: localRequest });
    expect(mocks.matchRun).toHaveBeenCalledWith(localRequest.id);
    expect(mocks.organisationIds).not.toHaveBeenCalled();
  });

  it("allows authorised MapAble staff", async () => {
    mocks.session.mockResolvedValue({
      id: "mapable-staff",
      primaryRole: "mapable_admin",
      roles: ["mapable_admin"],
    });
    expect((await review()).status).toBe(200);
    expect(mocks.matchRun).toHaveBeenCalledWith(localRequest.id);
    expect(mocks.organisationIds).not.toHaveBeenCalled();
  });

  it("allows a coordinator belonging to the assigned organisation", async () => {
    mocks.findUnique.mockResolvedValue({
      ...localRequest,
      status: "matched",
      assignedOrganisationId: "coordinator-org",
    });
    expect((await review()).status).toBe(200);
    expect(mocks.organisationIds).toHaveBeenCalledWith(coordinator.id);
    expect(mocks.matchRun).toHaveBeenCalledWith(localRequest.id);
  });

  it("denies a coordinator outside the assigned organisation", async () => {
    mocks.findUnique.mockResolvedValue({
      ...localRequest,
      status: "matched",
      assignedOrganisationId: "another-org",
    });
    const response = await review();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
    expect(mocks.matchRun).not.toHaveBeenCalled();
  });

  it("fails closed when organisation authority cannot be established", async () => {
    mocks.findUnique.mockResolvedValue({
      ...localRequest,
      assignedOrganisationId: "coordinator-org",
    });
    mocks.organisationIds.mockRejectedValue(
      new Error("Membership unavailable"),
    );
    expect((await review()).status).toBe(404);
    expect(mocks.matchRun).not.toHaveBeenCalled();
  });

  it("keeps the existing matching-review role gate for an assigned provider", async () => {
    mocks.session.mockResolvedValue({
      id: "provider-user",
      primaryRole: "provider_admin",
      roles: ["provider_admin"],
    });
    mocks.findUnique.mockResolvedValue({
      ...localRequest,
      assignedOrganisationId: "coordinator-org",
    });
    expect((await review()).status).toBe(403);
    expect(mocks.matchRun).not.toHaveBeenCalled();
  });

  it.each([
    { source: "mapable_local", version: 2 },
    { source: "mapable_local" },
  ])(
    "protects Local source even with unknown metadata version %j",
    async (intakeMetadata) => {
      mocks.findUnique.mockResolvedValue({ ...localRequest, intakeMetadata });
      expect((await review()).status).toBe(404);
      expect(mocks.matchRun).not.toHaveBeenCalled();
    },
  );

  it.each([null, { source: "care_intake", version: 1 }])(
    "preserves existing non-Local coordinator review for %j",
    async (intakeMetadata) => {
      const request = { ...localRequest, intakeMetadata };
      mocks.findUnique.mockResolvedValue(request);
      const response = await review();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ run, careRequest: request });
      expect(mocks.organisationIds).not.toHaveBeenCalled();
    },
  );

  it("preserves the participant ownership check for non-Local requests", async () => {
    mocks.session.mockResolvedValue({
      id: "another-participant",
      primaryRole: "participant",
      roles: ["participant"],
    });
    mocks.findUnique.mockResolvedValue({
      ...localRequest,
      intakeMetadata: null,
    });
    expect((await review()).status).toBe(403);
    expect(mocks.matchRun).not.toHaveBeenCalled();
  });

  it("returns the same generic not-found response for an absent request", async () => {
    mocks.findUnique.mockResolvedValue(null);
    const response = await review();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
    expect(mocks.matchRun).not.toHaveBeenCalled();
  });

  it("requires a session before reading the request or match run", async () => {
    mocks.session.mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    expect((await review()).status).toBe(401);
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.matchRun).not.toHaveBeenCalled();
  });
});
