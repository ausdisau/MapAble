import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  findUnique: vi.fn(),
  committedFindUnique: vi.fn(),
  create: vi.fn(),
  audit: vi.fn(),
  offering: vi.fn(),
  consent: vi.fn(),
  notify: vi.fn(),
  calendar: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: mocks.transaction,
    careRequest: {
      findUnique: mocks.committedFindUnique,
      create: mocks.create,
    },
  },
}));
vi.mock("@/lib/audit/audit-event-service", () => ({
  createAuditEvent: mocks.audit,
}));
vi.mock("@/lib/local/discovery-service", () => ({
  getLocalOfferingForRequest: mocks.offering,
}));
vi.mock("@/lib/consent/consent-service", () => ({
  checkConsent: mocks.consent,
}));
vi.mock("@/lib/notifications/notification-service", () => ({
  notifyUser: mocks.notify,
}));
vi.mock("@/lib/calendar/calendar-service", () => ({
  syncCalendarForCareRequest: mocks.calendar,
}));

import { createCareRequest } from "@/lib/care/care-request-service";
import { createLocalCareRequest } from "@/lib/care/local-request-service";

const actor = {
  id: "participant-a",
  primaryRole: "participant" as const,
  roles: ["participant" as const],
};
const input = {
  offeringId: "offering-one",
  offeringUpdatedAt: "2026-12-09T03:00:00.000Z",
  suburb: "Mount Druitt",
  state: "NSW",
  searchCriteria: {
    serviceType: "community_access",
    accessFeatures: ["step_free"],
    communicationCapabilities: ["aac"],
  },
  requestType: "community_access" as const,
  title: "Help getting to a community activity",
  description: "I would like to discuss weekly support.",
  idempotencyKey: "b92895da-e16b-4f2f-bd72-f37086c0660c",
  reviewed: true as const,
};
const offering = {
  offeringId: input.offeringId,
  organisationId: "org-one",
  organisationName: "Example supplier",
  title: "Community support",
  serviceType: "community_access",
  freshness: { updatedAt: input.offeringUpdatedAt },
  evidence: { status: "declared" },
  availability: "unknown",
};
type SavedRecord = Record<string, unknown> & {
  id: string;
  participantId: string;
  status: string;
  intakeMetadata: Record<string, unknown>;
};
let saved: SavedRecord | null;
const tx = {
  careRequest: { findUnique: mocks.findUnique, create: mocks.create },
};

beforeEach(() => {
  vi.clearAllMocks();
  saved = null;
  vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
  vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "true");
  mocks.offering.mockResolvedValue(offering);
  mocks.audit.mockResolvedValue(undefined);
  mocks.consent.mockResolvedValue(false);
  mocks.findUnique.mockImplementation(async () => saved);
  mocks.committedFindUnique.mockImplementation(async () => saved);
  mocks.create.mockImplementation(async ({ data }: { data: SavedRecord }) => {
    saved = {
      assignedOrganisationId: null,
      bookingId: null,
      careBooking: null,
      ...data,
    };
    return saved;
  });
  mocks.transaction.mockImplementation(
    async (command: (client: typeof tx) => Promise<unknown>) => {
      const before = saved;
      try {
        return await command(tx);
      } catch (error) {
        saved = before;
        throw error;
      }
    },
  );
});
afterEach(() => vi.unstubAllEnvs());

describe("Local to canonical Care draft command", () => {
  it("derives ownership from the actor and commits a private, unassigned draft with audit", async () => {
    const result = await createLocalCareRequest(actor, input);
    expect(result).toMatchObject({
      created: true,
      request: { status: "draft" },
    });
    expect(saved).toMatchObject({
      id: result.request.id,
      participantId: actor.id,
      createdById: actor.id,
      status: "draft",
      suburb: "mount druitt",
      shareAccessibility: false,
      linkedTransportRequired: false,
      intakeMetadata: {
        source: "mapable_local",
        searchCriteria: {
          serviceType: "community access",
          accessFeatures: ["step free"],
          communicationCapabilities: ["aac"],
        },
        offering: { id: "offering-one", organisationId: "org-one" },
      },
    });
    expect(saved?.assignedOrganisationId).toBeNull();
    expect(saved?.bookingId).toBeNull();
    expect(mocks.create.mock.calls[0][0].data).not.toHaveProperty(
      "assignedOrganisationId",
    );
    expect(saved?.accessRequirementsSummary).toBeUndefined();
    expect(mocks.offering).toHaveBeenCalledWith(
      {
        offeringId: "offering-one",
        suburb: "mount druitt",
        state: "NSW",
        searchCriteria: {
          serviceType: "community access",
          accessFeatures: ["step free"],
          communicationCapabilities: ["aac"],
        },
      },
      tx,
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        participantId: actor.id,
        entityId: result.request.id,
        action: "care_request.created",
        tx,
      }),
    );
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.calendar).not.toHaveBeenCalled();
  });

  it("replays the same command without creating another draft or audit", async () => {
    const first = await createLocalCareRequest(actor, input);
    const repeated = await createLocalCareRequest(actor, input);
    expect(repeated).toEqual({ request: first.request, created: false });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });

  it("rejects a changed payload under an already used key", async () => {
    await createLocalCareRequest(actor, input);
    await expect(
      createLocalCareRequest(actor, {
        ...input,
        description: "Different support",
      }),
    ).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
      status: 409,
    });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("recovers an identical unique-key race only after transaction rollback", async () => {
    const first = await createLocalCareRequest(actor, input);
    mocks.findUnique.mockResolvedValueOnce(null);
    mocks.create.mockRejectedValueOnce({ code: "P2002" });
    const repeated = await createLocalCareRequest(actor, input);
    expect(repeated).toEqual({ request: first.request, created: false });
    expect(mocks.committedFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: first.request.id } }),
    );
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });

  it("does not swallow an unrelated uniqueness failure", async () => {
    mocks.create.mockRejectedValueOnce({ code: "P2002" });
    await expect(createLocalCareRequest(actor, input)).rejects.toMatchObject({
      code: "P2002",
    });
  });

  it("rolls the draft back when its audit write fails", async () => {
    mocks.audit.mockRejectedValueOnce(new Error("AUDIT_UNAVAILABLE"));
    await expect(createLocalCareRequest(actor, input)).rejects.toThrow(
      "AUDIT_UNAVAILABLE",
    );
    expect(saved).toBeNull();
  });

  it("does not describe an already progressed request as a saved draft", async () => {
    await createLocalCareRequest(actor, input);
    if (!saved) throw new Error("Fixture not created");
    saved.status = "submitted";
    await expect(createLocalCareRequest(actor, input)).rejects.toMatchObject({
      code: "REQUEST_ALREADY_PROGRESSING",
      status: 409,
    });
  });

  it.each([
    { assignedOrganisationId: "assigned-org" },
    { bookingId: "linked-booking" },
    { careBooking: { id: "care-booking" } },
  ])(
    "does not replay a bound record as a private draft: %o",
    async (binding) => {
      const first = await createLocalCareRequest(actor, input);
      if (!saved) throw new Error("Fixture not created");
      Object.assign(saved, binding);
      await expect(createLocalCareRequest(actor, input)).rejects.toMatchObject({
        code: "REQUEST_ALREADY_PROGRESSING",
        existingRequestId: first.request.id,
      });
      expect(mocks.create).toHaveBeenCalledTimes(1);
    },
  );

  it("scopes the idempotency identity to the authenticated participant", async () => {
    const first = await createLocalCareRequest(actor, input);
    saved = null;
    const second = await createLocalCareRequest(
      { ...actor, id: "participant-b" },
      input,
    );
    expect(second.request.id).not.toBe(first.request.id);
    expect(saved).toMatchObject({ participantId: "participant-b" });
  });

  it("allows an assigned participant role without relying on the primary role alone", async () => {
    await expect(
      createLocalCareRequest(
        { ...actor, primaryRole: "provider_admin" },
        input,
      ),
    ).resolves.toMatchObject({ created: true });
  });

  it.each(["provider_admin", "family_member", "support_coordinator"] as const)(
    "denies %s acting without a participant role",
    async (primaryRole) => {
      await expect(
        createLocalCareRequest(
          { id: "actor", primaryRole, roles: [primaryRole] },
          input,
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
      expect(mocks.transaction).not.toHaveBeenCalled();
    },
  );

  it("fails closed when the request flag is disabled", async () => {
    vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "false");
    await expect(createLocalCareRequest(actor, input)).rejects.toMatchObject({
      code: "LOCAL_REQUESTS_DISABLED",
      status: 503,
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejects client identity, assignment and disclosure fields", async () => {
    await expect(
      createLocalCareRequest(actor, {
        ...input,
        participantId: "someone-else",
        assignedOrganisationId: "other-org",
        shareAccessibility: true,
      }),
    ).rejects.toMatchObject({ name: "ZodError" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("requires explicit review", async () => {
    await expect(
      createLocalCareRequest(actor, { ...input, reviewed: false }),
    ).rejects.toMatchObject({ name: "ZodError" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("binds required search criteria into the idempotency receipt", async () => {
    await createLocalCareRequest(actor, input);
    await expect(
      createLocalCareRequest(actor, {
        ...input,
        searchCriteria: { ...input.searchCriteria, accessFeatures: [] },
      }),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("revalidates publication and locality before the first save", async () => {
    mocks.offering.mockResolvedValueOnce(null);
    await expect(createLocalCareRequest(actor, input)).rejects.toMatchObject({
      code: "OFFERING_UNAVAILABLE",
      status: 409,
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rejects stale reviewed source details", async () => {
    mocks.offering.mockResolvedValueOnce({
      ...offering,
      freshness: { updatedAt: "2026-12-09T04:00:00.000Z" },
    });
    await expect(createLocalCareRequest(actor, input)).rejects.toMatchObject({
      code: "OFFERING_CHANGED",
      status: 409,
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe("shared Care accessibility disclosure gate", () => {
  const careInput = {
    participantId: actor.id,
    createdById: actor.id,
    requestType: input.requestType,
    title: input.title,
    description: input.description,
  };

  it("requires explicit confirmation before checking disclosure consent", async () => {
    await expect(
      createCareRequest({
        ...careInput,
        shareAccessibility: true,
        shareAccessibilityConfirmed: false,
        accessRequirementsSummary: "Private access detail",
      }),
    ).rejects.toThrow("CONSENT_REQUIRED");
    expect(mocks.consent).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("requires active consent even when the share flag is set without a summary", async () => {
    await expect(
      createCareRequest({
        ...careInput,
        shareAccessibility: true,
        shareAccessibilityConfirmed: true,
      }),
    ).rejects.toThrow("CONSENT_REQUIRED");
    expect(mocks.consent).toHaveBeenCalledTimes(1);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
