import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: mocks.transaction },
}));
vi.mock("@/lib/audit/audit-event-service", () => ({
  createAuditEvent: mocks.audit,
}));
import type { LocalCatalogueDraftContentV2 } from "@/lib/local/catalogue-contracts";
import { localCatalogueDraftContentV2Schema } from "@/lib/local/catalogue-contracts";
import { buildLocalPublicationPreview } from "@/lib/local/catalogue-publication-policy";
import {
  getLocalCatalogueDetail,
  saveLocalCatalogueDraft,
  submitLocalPublication,
  withdrawLocalPublication,
} from "@/lib/local/catalogue-publication-service";

const actor = { id: "provider-a", primaryRole: "provider_admin" as const };
const updatedAt = new Date("2026-12-09T00:00:00.000Z");
const now = new Date("2026-12-14T00:00:00.000Z");
const offering = {
  id: "offering-a",
  organisationId: "org-a",
  title: "Support",
  description: "Synthetic support",
  serviceType: "community_access",
  updatedAt,
  status: "active",
  deletedAt: null,
};
const organisation = {
  id: "org-a",
  name: "Synthetic provider",
  status: "active",
  verificationStatus: "verified",
  organisationType: "care_provider",
};
const content: LocalCatalogueDraftContentV2 = {
  version: 2,
  title: "Support",
  description: "Synthetic support",
  serviceTypeLabel: "community_access",
  coverages: [
    {
      coverageKey: "home",
      suburb: "Mount Druitt",
      state: "NSW",
      sourceLabel: "Mount Druitt NSW",
      scopeLabel: "At participant location",
      deliveryMode: "AT_PARTICIPANT",
      assertedAt: updatedAt.toISOString(),
      validFrom: updatedAt.toISOString(),
      expiresAt: "2027-01-01T00:00:00.000Z",
      assertions: [],
    },
  ],
};
type Entry = {
  offeringId: string;
  organisationId: string;
  status: string;
  version: number;
  currentDecisionId?: string | null;
};
type Draft = {
  offeringId: string;
  version: number;
  sourceOfferingUpdatedAt: Date;
  content: LocalCatalogueDraftContentV2;
};
type Receipt = {
  requestHash: string;
  offeringId: string;
  organisationId: string;
  response: unknown;
};
let state: {
  entry: Entry;
  draft: Draft | null;
  receipts: Record<string, Receipt>;
};
let membershipRole: string | null;
let tx: ReturnType<typeof makeTransaction>;

function receiptKey(args: {
  where: {
    actorUserId_operation_idempotencyKeyHash: {
      operation: string;
      idempotencyKeyHash: string;
    };
  };
}) {
  return (
    args.where.actorUserId_operation_idempotencyKeyHash.operation +
    args.where.actorUserId_operation_idempotencyKeyHash.idempotencyKeyHash
  );
}
function makeTransaction() {
  return {
    $queryRaw: vi
      .fn()
      .mockImplementation(async (parts: TemplateStringsArray) => {
        const sql = Array.isArray(parts) ? parts.join("") : "";
        if (sql.includes('FROM "User"'))
          return [{ id: actor.id, primaryRole: actor.primaryRole }];
        if (sql.includes('FROM "OrganisationMember"'))
          return membershipRole
            ? [{ id: "member-a", role: membershipRole }]
            : [];
        if (sql.includes("clock_timestamp")) return [{ now }];
        return [];
      }),
    providerServiceOffering: {
      findUnique: vi.fn().mockResolvedValue(offering),
      findFirst: vi.fn().mockResolvedValue(offering),
    },
    organisation: {
      findUnique: vi.fn().mockResolvedValue(organisation),
      findUniqueOrThrow: vi.fn().mockResolvedValue(organisation),
    },
    localCatalogueEntry: {
      upsert: vi.fn().mockImplementation(async () => state.entry),
      findUnique: vi.fn().mockImplementation(async () => state.entry),
      findUniqueOrThrow: vi.fn().mockImplementation(async () => state.entry),
      update: vi
        .fn()
        .mockImplementation(
          async ({
            data,
          }: {
            data: Omit<Partial<Entry>, "version"> & {
              version?: { increment: number };
            };
          }) => {
            state.entry = {
              ...state.entry,
              ...data,
              version: state.entry.version + (data.version?.increment ?? 0),
            } as Entry;
            return state.entry;
          },
        ),
    },
    localCatalogueDraft: {
      findUnique: vi.fn().mockImplementation(async () => state.draft),
      upsert: vi
        .fn()
        .mockImplementation(
          async ({
            create,
            update,
          }: {
            create: Omit<Draft, "version">;
            update: { content: LocalCatalogueDraftContentV2 };
          }) => {
            state.draft = state.draft
              ? {
                  ...state.draft,
                  content: update.content,
                  version: state.draft.version + 1,
                }
              : { ...create, version: 1 };
            return state.draft;
          },
        ),
    },
    localCatalogueCommandReceipt: {
      findUnique: vi
        .fn()
        .mockImplementation(
          async (args: Parameters<typeof receiptKey>[0]) =>
            state.receipts[receiptKey(args)] ?? null,
        ),
      create: vi
        .fn()
        .mockImplementation(
          async ({
            data,
          }: {
            data: Receipt & { operation: string; idempotencyKeyHash: string };
          }) => {
            state.receipts[data.operation + data.idempotencyKeyHash] = data;
            return data;
          },
        ),
    },
    localPublicationGrant: {
      findFirst: vi.fn().mockResolvedValue(null),
      updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      create: vi
        .fn()
        .mockImplementation(
          async ({ data }: { data: Record<string, unknown> }) => ({
            id: "grant-a",
            ...data,
          }),
        ),
    },
    localOfferingRevision: {
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi
        .fn()
        .mockImplementation(
          async ({ data }: { data: Record<string, unknown> }) => ({
            id: "revision-a",
            ...data,
          }),
        ),
    },
    localCoverage: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    localFeatureAssertion: {
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    providerCapabilityEvidence: { findMany: vi.fn().mockResolvedValue([]) },
  };
}
function draftInput() {
  return {
    offeringId: offering.id,
    expectedDraftVersion: 0,
    sourceOfferingUpdatedAt: updatedAt.toISOString(),
    content,
    idempotencyKey: "0dfe182f-6039-44ce-854c-39c31d5f86c4",
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  membershipRole = "provider_admin";
  vi.stubEnv("MAPABLE_LOCAL_MANAGEMENT_ENABLED", "true");
  state = {
    entry: {
      offeringId: offering.id,
      organisationId: organisation.id,
      status: "UNPUBLISHED",
      version: 0,
    },
    draft: null,
    receipts: {},
  };
  tx = makeTransaction();
  mocks.audit.mockResolvedValue(undefined);
  mocks.transaction.mockImplementation(
    async (work: (client: typeof tx) => Promise<unknown>) => {
      const before = structuredClone(state);
      try {
        return await work(tx);
      } catch (error) {
        state = before;
        throw error;
      }
    },
  );
});
afterEach(() => vi.unstubAllEnvs());

describe("Local publication commands", () => {
  it("loads an overlong legacy service type as an incomplete private label requiring correction", async () => {
    const originalServiceType = "s".repeat(101);
    const legacyOffering = {
      ...offering,
      serviceType: originalServiceType,
    };
    tx.providerServiceOffering.findFirst.mockResolvedValue(legacyOffering);
    const detail = await getLocalCatalogueDetail(
      actor,
      offering.id,
      organisation.id,
    );
    expect(
      localCatalogueDraftContentV2Schema.safeParse(detail.content).success,
    ).toBe(true);
    expect(
      localCatalogueDraftContentV2Schema
        .passthrough()
        .safeParse(detail.preview.content).success,
    ).toBe(true);
    expect(detail.content.serviceTypeLabel).toBe("");
    expect(detail.preview.valid).toBe(false);
    expect(detail.preview.errors).toContain("Enter the service type.");
    expect(legacyOffering.serviceType).toBe(originalServiceType);
    expect(tx.localCatalogueDraft.upsert).not.toHaveBeenCalled();

    const completeCoverage = {
      ...detail.content,
      coverages: content.coverages,
    };
    const incomplete = buildLocalPublicationPreview(
      organisation.name,
      completeCoverage,
      now,
    );
    expect(incomplete.valid).toBe(false);
    expect(incomplete.errors).toEqual(["Enter the service type."]);
    expect(
      buildLocalPublicationPreview(
        organisation.name,
        { ...completeCoverage, serviceTypeLabel: "Community access" },
        now,
      ).valid,
    ).toBe(true);
  });

  it("preserves a legacy service type at the public label length limit", async () => {
    const serviceType = "s".repeat(100);
    tx.providerServiceOffering.findFirst.mockResolvedValue({
      ...offering,
      serviceType,
    });
    const detail = await getLocalCatalogueDetail(
      actor,
      offering.id,
      organisation.id,
    );
    expect(detail.content.serviceTypeLabel).toBe(serviceType);
    expect(detail.preview.errors).not.toContain("Enter the service type.");
  });

  it("saves partial private editing work without changing public lifecycle version", async () => {
    const input = draftInput();
    input.content = { ...content, title: "", coverages: [] };
    const result = await saveLocalCatalogueDraft(actor, input);
    expect(result).toMatchObject({
      created: true,
      draftVersion: 1,
      entryVersion: 0,
      status: "UNPUBLISHED",
    });
    expect(state.draft?.content.title).toBe("");
    expect(tx.localOfferingRevision.create).not.toHaveBeenCalled();
    expect(mocks.audit.mock.calls[0][0].tx).toBe(tx);
    expect(Object.keys(state.receipts)).toHaveLength(1);
  });

  it("replays the same payload and rejects a changed payload using the same key", async () => {
    const input = draftInput();
    await saveLocalCatalogueDraft(actor, input);
    expect(await saveLocalCatalogueDraft(actor, input)).toMatchObject({
      created: false,
      draftVersion: 1,
    });
    expect(tx.localCatalogueDraft.upsert).toHaveBeenCalledTimes(1);
    await expect(
      saveLocalCatalogueDraft(actor, {
        ...input,
        content: { ...input.content, title: "Different" },
      }),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT", status: 409 });
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });

  it("does not disclose a saved receipt after scoped membership is removed", async () => {
    const input = draftInput();
    await saveLocalCatalogueDraft(actor, input);
    membershipRole = null;
    await expect(saveLocalCatalogueDraft(actor, input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("rejects stale source and optimistic draft versions before writing", async () => {
    await expect(
      saveLocalCatalogueDraft(actor, {
        ...draftInput(),
        sourceOfferingUpdatedAt: now.toISOString(),
      }),
    ).rejects.toMatchObject({ code: "CATALOGUE_CHANGED" });
    await expect(
      saveLocalCatalogueDraft(actor, {
        ...draftInput(),
        expectedDraftVersion: 1,
      }),
    ).rejects.toMatchObject({ code: "CATALOGUE_CHANGED" });
    expect(tx.localCatalogueDraft.upsert).not.toHaveBeenCalled();
  });

  it("fails the whole command when the atomic audit fails", async () => {
    mocks.audit.mockRejectedValue(new Error("Synthetic audit failure"));
    await expect(saveLocalCatalogueDraft(actor, draftInput())).rejects.toThrow(
      "Synthetic audit failure",
    );
    expect(state.draft).toBeNull();
    expect(state.receipts).toEqual({});
  });

  it("submits an immutable scoped revision plus finite provider permission without publishing it", async () => {
    await saveLocalCatalogueDraft(actor, draftInput());
    const result = await submitLocalPublication(actor, {
      offeringId: offering.id,
      expectedEntryVersion: 0,
      expectedDraftVersion: 1,
      expectedSourceUpdatedAt: updatedAt.toISOString(),
      reviewedPublicContentHash: buildLocalPublicationPreview(
        organisation.name,
        content,
        now,
      ).publicContentHash,
      providerAuthorised: true,
      termsVersion: "local-publication-1",
      validUntil: "2027-03-01T00:00:00.000Z",
      idempotencyKey: "252a51c2-9026-459f-b7c7-3c574e780ce4",
    });
    expect(result).toMatchObject({
      revisionId: "revision-a",
      grantId: "grant-a",
      status: "UNPUBLISHED",
    });
    expect(tx.localCoverage.createMany.mock.calls[0][0].data[0]).toMatchObject({
      suburbKey: "mount druitt",
      stateCode: "NSW",
      revisionId: "revision-a",
    });
    expect(tx.localPublicationGrant.create.mock.calls[0][0].data).toMatchObject(
      {
        authorisedById: actor.id,
        authorityReceipt: {
          basis: "organisation_member_role",
          organisationId: organisation.id,
        },
      },
    );
    expect(tx.localCatalogueEntry.update).not.toHaveBeenCalled();
  });

  it("requires the exact current organisation name and complete reviewed preview", async () => {
    await saveLocalCatalogueDraft(actor, draftInput());
    await expect(
      submitLocalPublication(actor, {
        offeringId: offering.id,
        expectedEntryVersion: 0,
        expectedDraftVersion: 1,
        expectedSourceUpdatedAt: updatedAt.toISOString(),
        reviewedPublicContentHash: buildLocalPublicationPreview(
          "Old organisation name",
          content,
          now,
        ).publicContentHash,
        providerAuthorised: true,
        termsVersion: "local-publication-1",
        validUntil: "2027-03-01T00:00:00.000Z",
        idempotencyKey: "252a51c2-9026-459f-b7c7-3c574e780ce4",
      }),
    ).rejects.toMatchObject({ code: "CATALOGUE_CHANGED" });
    expect(tx.localPublicationGrant.create).not.toHaveBeenCalled();
  });

  it("withdraws all pending and active grants and never reactivates them on command replay", async () => {
    state.entry = {
      ...state.entry,
      status: "PUBLISHED",
      currentDecisionId: "decision-a",
      version: 2,
    };
    const input = {
      offeringId: offering.id,
      expectedEntryVersion: 2,
      reason: "Coverage correction",
      idempotencyKey: "cb7a02c6-d54c-45e9-a545-0bc84a213080",
    };
    expect(await withdrawLocalPublication(actor, input)).toMatchObject({
      status: "WITHDRAWN",
      entryVersion: 3,
    });
    expect(tx.localPublicationGrant.updateMany).toHaveBeenCalledWith({
      where: { offeringId: offering.id, revokedAt: null },
      data: expect.objectContaining({
        revokedById: actor.id,
        version: { increment: 1 },
      }),
    });
    expect(state.entry.currentDecisionId).toBeNull();
    expect(await withdrawLocalPublication(actor, input)).toMatchObject({
      created: false,
      status: "WITHDRAWN",
    });
    expect(tx.localPublicationGrant.updateMany).toHaveBeenCalledTimes(1);
  });
});
