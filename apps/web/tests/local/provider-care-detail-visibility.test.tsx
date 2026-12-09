import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ProviderCareDetailPage from "@/app/provider/(console)/care/[careRequestId]/page";

const mocks = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  organisationIds: vi.fn(),
  findUnique: vi.fn(),
  actions: vi.fn(() => null),
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));

vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@/lib/auth/guards", () => ({ requireAuth: mocks.requireAuth }));
vi.mock("@/lib/api/organisation-scope", () => ({
  getUserOrganisationIds: mocks.organisationIds,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { careRequest: { findUnique: mocks.findUnique } },
}));
vi.mock("@/components/phase3/ProviderCareActions", () => ({
  ProviderCareActions: mocks.actions,
}));

// The real Care authority helper and role checks run in these page regressions.
const provider = {
  id: "provider-user",
  primaryRole: "provider_admin",
  roles: ["provider_admin"],
};
const privateDraft = {
  id: "local_private-draft",
  participantId: "participant-owner",
  assignedOrganisationId: null,
  status: "draft",
  bookingId: null,
  careBooking: null,
  title: "Private support draft",
  description: "A participant's private support narrative.",
  intakeMetadata: { source: "mapable_local", version: 1 },
};

function page() {
  return ProviderCareDetailPage({
    params: Promise.resolve({ careRequestId: privateDraft.id }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAuth.mockResolvedValue(provider);
  mocks.organisationIds.mockResolvedValue(["provider-org"]);
  mocks.findUnique.mockResolvedValue(privateDraft);
});

describe("provider Care detail visibility", () => {
  it("denies an unassigned Local draft even when a provider knows its ID", async () => {
    await expect(page()).rejects.toThrow("NOT_FOUND");
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { id: privateDraft.id },
    });
    expect(mocks.organisationIds).not.toHaveBeenCalled();
    expect(mocks.actions).not.toHaveBeenCalled();
  });

  it("denies a request assigned to another organisation before rendering its narrative or actions", async () => {
    mocks.findUnique.mockResolvedValue({
      ...privateDraft,
      assignedOrganisationId: "another-org",
      status: "awaiting_provider_response",
    });
    await expect(page()).rejects.toThrow("NOT_FOUND");
    expect(mocks.organisationIds).toHaveBeenCalledWith(provider.id);
    expect(mocks.actions).not.toHaveBeenCalled();
  });

  it("preserves access for a member of the assigned organisation", async () => {
    mocks.findUnique.mockResolvedValue({
      ...privateDraft,
      assignedOrganisationId: "provider-org",
      status: "awaiting_provider_response",
    });
    const html = renderToStaticMarkup(await page());
    expect(html).toContain(privateDraft.title);
    expect(html).toContain("private support narrative");
    expect(mocks.organisationIds).toHaveBeenCalledWith(provider.id);
    expect(mocks.notFound).not.toHaveBeenCalled();
    expect(mocks.actions).toHaveBeenCalledWith(
      expect.objectContaining({ careRequestId: privateDraft.id }),
      expect.anything(),
    );
  });

  it("preserves the Care helper's owner visibility", async () => {
    mocks.requireAuth.mockResolvedValue({
      ...provider,
      id: privateDraft.participantId,
    });
    const html = renderToStaticMarkup(await page());
    expect(html).toContain(privateDraft.title);
    expect(mocks.organisationIds).not.toHaveBeenCalled();
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it("preserves the Care helper's authorised MapAble staff visibility", async () => {
    mocks.requireAuth.mockResolvedValue({
      id: "mapable-staff",
      primaryRole: "mapable_admin",
      roles: ["mapable_admin"],
    });
    const html = renderToStaticMarkup(await page());
    expect(html).toContain(privateDraft.title);
    expect(mocks.organisationIds).not.toHaveBeenCalled();
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it("uses the same not-found response for absent and unauthorised requests", async () => {
    mocks.findUnique.mockResolvedValue(null);
    await expect(page()).rejects.toThrow("NOT_FOUND");
    expect(mocks.organisationIds).not.toHaveBeenCalled();
    expect(mocks.actions).not.toHaveBeenCalled();
  });

  it("fails closed when organisation authority cannot be established", async () => {
    mocks.findUnique.mockResolvedValue({
      ...privateDraft,
      assignedOrganisationId: "provider-org",
    });
    mocks.organisationIds.mockRejectedValue(
      new Error("Membership unavailable"),
    );
    await expect(page()).rejects.toThrow("NOT_FOUND");
    expect(mocks.actions).not.toHaveBeenCalled();
  });
});
