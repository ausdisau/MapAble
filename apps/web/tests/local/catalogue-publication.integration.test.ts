import { randomUUID } from "node:crypto";

import { Prisma, PrismaClient } from "@prisma/client";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { LocalCatalogueDraftContentV2 } from "@/lib/local/catalogue-contracts";
import { buildLocalPublicationPreview } from "@/lib/local/catalogue-publication-policy";

const explicitUrl = process.env.MAPABLE_LOCAL_SYNTHETIC_DATABASE_URL;
const enabled =
  process.env.MAPABLE_LOCAL_SYNTHETIC_TESTS === "true" &&
  process.env.NODE_ENV === "test";
let client: PrismaClient;
let currentTx: Prisma.TransactionClient;
let service: typeof import("@/lib/local/catalogue-publication-service");
const ROLLBACK = new Error("Intentional synthetic fixture rollback");

// Every fixture rolls back. The adapter runs the production domain SQL against
// real PostgreSQL while reusing that fixture transaction. This suite verifies
// DB constraints and state transitions, not independent transaction races.
async function fixture<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  let result: T;
  try {
    await client.$transaction(
      async (tx) => {
        currentTx = tx;
        result = await work(tx);
        throw ROLLBACK;
      },
      { timeout: 180000, maxWait: 10000 },
    );
  } catch (error) {
    if (error !== ROLLBACK) throw error;
  }
  return result!;
}

async function seed(tx: Prisma.TransactionClient) {
  const prefix = `synthetic-pub-${randomUUID()}`;
  const provider = await tx.user.create({
    data: {
      id: `${prefix}-provider`,
      name: "Synthetic provider",
      email: `${prefix}-provider@example.invalid`,
      passwordHash: "synthetic-only",
      primaryRole: "provider_admin",
    },
  });
  const operator = await tx.user.create({
    data: {
      id: `${prefix}-operator`,
      name: "Synthetic operator",
      email: `${prefix}-operator@example.invalid`,
      passwordHash: "synthetic-only",
      primaryRole: "mapable_admin",
    },
  });
  const organisation = await tx.organisation.create({
    data: {
      id: `${prefix}-org`,
      name: "Synthetic catalogue supplier",
      organisationType: "care_provider",
      status: "active",
      verificationStatus: "verified",
    },
  });
  const membership = await tx.organisationMember.create({
    data: {
      userId: provider.id,
      organisationId: organisation.id,
      role: "provider_admin",
    },
  });
  const offering = await tx.providerServiceOffering.create({
    data: {
      id: `${prefix}-offering`,
      organisationId: organisation.id,
      serviceType: "community_access",
      title: "Synthetic local support",
      description: "Synthetic catalogue test only",
    },
  });
  const [{ now }] = await tx.$queryRaw<
    Array<{ now: Date }>
  >`SELECT clock_timestamp() AS now`;
  const assertedAt = new Date(now.getTime() - 60000).toISOString();
  const expiresAt = new Date(now.getTime() + 86400000).toISOString();
  const content: LocalCatalogueDraftContentV2 = {
    version: 2,
    title: offering.title,
    description: offering.description,
    serviceTypeLabel: offering.serviceType,
    coverages: [
      {
        coverageKey: "home",
        suburb: "Mount Druitt",
        state: "NSW",
        sourceLabel: "Mount Druitt NSW",
        scopeLabel: "At participant location",
        deliveryMode: "AT_PARTICIPANT",
        assertedAt,
        validFrom: assertedAt,
        expiresAt,
        assertions: [
          {
            kind: "ACCESS",
            featureKey: "step free",
            label: "Step-free access",
            value: "SUPPORTED",
            basis: "PROVIDER_DECLARED",
            assertedAt,
            validFrom: assertedAt,
            expiresAt,
            sourceEvidenceId: null,
          },
        ],
      },
    ],
  };
  return {
    provider,
    operator,
    organisation,
    membership,
    offering,
    content,
    now,
  };
}

describe.skipIf(!enabled)(
  "Local publication on disposable synthetic PostgreSQL",
  () => {
    beforeAll(async () => {
      if (
        !explicitUrl ||
        decodeURIComponent(new URL(explicitUrl).pathname.slice(1)) !==
          "mapable_local_catalogue_synthetic"
      ) {
        throw new Error(
          "Explicit isolated synthetic database URL is required; DATABASE_URL fallback is forbidden.",
        );
      }
      client = new PrismaClient({
        datasources: { db: { url: explicitUrl } },
        log: [],
      });
      vi.doMock("@/lib/prisma", () => ({
        prisma: {
          $transaction: (
            work: (tx: Prisma.TransactionClient) => Promise<unknown>,
          ) => work(currentTx),
          localOfferingRevision: {
            findUnique: (args: Prisma.LocalOfferingRevisionFindUniqueArgs) =>
              currentTx.localOfferingRevision.findUnique(args),
          },
        },
      }));
      service = await import("@/lib/local/catalogue-publication-service");
    });
    afterEach(() => vi.unstubAllEnvs());
    afterAll(async () => {
      await client?.$disconnect();
      vi.doUnmock("@/lib/prisma");
    });

    function flags() {
      vi.stubEnv("MAPABLE_LOCAL_MANAGEMENT_ENABLED", "true");
      vi.stubEnv("MAPABLE_LOCAL_CATALOGUE_MODE", "persistent");
      vi.stubEnv("MAPABLE_REQUIRE_ADMIN_BREAK_GLASS", "false");
    }

    it("pages every owned Core offering beyond 500 and manages a later offering without exposing another provider", async () => {
      flags();
      await fixture(async (tx) => {
        const { provider, organisation, offering, content, now } =
          await seed(tx);
        const other = await tx.organisation.create({
          data: {
            name: "Other synthetic inventory owner",
            organisationType: "care_provider",
          },
        });
        const prefix = `synthetic-inventory-${randomUUID()}`;
        const ownedIds = Array.from(
          { length: 650 },
          (_, index) => `${prefix}-${String(index).padStart(4, "0")}-owned`,
        );
        const foreignIds = Array.from(
          { length: 650 },
          (_, index) => `${prefix}-${String(index).padStart(4, "0")}-other`,
        );
        await tx.providerServiceOffering.createMany({
          data: [...ownedIds, ...foreignIds].map((id) => ({
            id,
            organisationId: id.endsWith("-owned")
              ? organisation.id
              : other.id,
            serviceType: "community_access",
            title: "Synthetic inventory service",
            description: "Synthetic management pagination fixture",
          })),
        });
        await tx.providerServiceOffering.create({
          data: {
            id: `${prefix}-deleted`,
            organisationId: organisation.id,
            serviceType: "community_access",
            title: "Deleted synthetic service",
            description: "Must be excluded from management inventory",
            deletedAt: now,
          },
        });

        const found: string[] = [];
        let cursor: string | undefined;
        let pages = 0;
        do {
          const page = await service.listLocalCatalogue(provider, {
            organisationId: organisation.id,
            limit: 50,
            ...(cursor ? { cursor } : {}),
          });
          expect(page.offerings.length).toBeLessThanOrEqual(50);
          expect(page.hasMore).toBe(page.nextCursor !== null);
          found.push(...page.offerings.map((item) => item.offeringId));
          cursor = page.nextCursor ?? undefined;
          pages += 1;
          expect(pages).toBeLessThan(20);
        } while (cursor);
        expect(found).toEqual([...ownedIds, offering.id].sort());
        expect(new Set(found).size).toBe(651);
        expect(pages).toBe(14);
        await expect(
          service.listLocalCatalogue(provider, {
            organisationId: other.id,
            limit: 50,
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          service.getLocalCatalogueDetail(
            provider,
            foreignIds[0],
            organisation.id,
          ),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });

        const target = ownedIds[649];
        expect(found.indexOf(target)).toBeGreaterThan(500);
        const detail = await service.getLocalCatalogueDetail(
          provider,
          target,
          organisation.id,
        );
        expect(detail).toMatchObject({
          offeringId: target,
          draftVersion: 0,
          entryVersion: 0,
          status: "UNPUBLISHED",
        });
        const edited = { ...content, title: "Reviewed later inventory row" };
        await service.saveLocalCatalogueDraft(provider, {
          offeringId: target,
          expectedDraftVersion: 0,
          sourceOfferingUpdatedAt: detail.sourceOfferingUpdatedAt,
          content: edited,
          idempotencyKey: randomUUID(),
        });
        const hash = buildLocalPublicationPreview(
          organisation.name,
          edited,
          now,
        ).publicContentHash;
        const submitted = await service.submitLocalPublication(provider, {
          offeringId: target,
          expectedSourceUpdatedAt: detail.sourceOfferingUpdatedAt,
          expectedEntryVersion: 0,
          expectedDraftVersion: 1,
          reviewedPublicContentHash: hash,
          providerAuthorised: true,
          termsVersion: "local-publication-1",
          validUntil: new Date(now.getTime() + 30 * 86400000).toISOString(),
          idempotencyKey: randomUUID(),
        });
        expect(submitted).toMatchObject({
          offeringId: target,
          status: "UNPUBLISHED",
        });
        await service.withdrawLocalPublication(provider, {
          offeringId: target,
          expectedEntryVersion: 0,
          reason: "Synthetic later inventory withdrawal",
          idempotencyKey: randomUUID(),
        });
        const withdrawn = await service.listLocalCatalogue(provider, {
          organisationId: organisation.id,
          status: "WITHDRAWN",
        });
        expect(withdrawn.offerings.map((item) => item.offeringId)).toEqual([
          target,
        ]);
        expect(withdrawn.hasMore).toBe(false);
      });
    }, 180000);

    it("saves partial work, binds a reviewed revision, requires separate approval and withdraws all grants", async () => {
      flags();
      await fixture(async (tx) => {
        const data = await seed(tx);
        const { provider, operator, organisation, offering, content, now } =
          data;
        const partial = {
          offeringId: offering.id,
          sourceOfferingUpdatedAt: offering.updatedAt.toISOString(),
          expectedDraftVersion: 0,
          content: { ...content, title: "", coverages: [] },
          idempotencyKey: randomUUID(),
        };
        expect(
          await service.saveLocalCatalogueDraft(provider, partial),
        ).toMatchObject({
          draftVersion: 1,
          entryVersion: 0,
          status: "UNPUBLISHED",
        });
        expect(
          await service.saveLocalCatalogueDraft(provider, partial),
        ).toMatchObject({ created: false, draftVersion: 1 });
        const complete = {
          ...partial,
          expectedDraftVersion: 1,
          content,
          idempotencyKey: randomUUID(),
        };
        await service.saveLocalCatalogueDraft(provider, complete);
        const hash = buildLocalPublicationPreview(
          organisation.name,
          content,
          now,
        ).publicContentHash;
        const submit = {
          offeringId: offering.id,
          expectedSourceUpdatedAt: offering.updatedAt.toISOString(),
          expectedEntryVersion: 0,
          expectedDraftVersion: 2,
          reviewedPublicContentHash: hash,
          providerAuthorised: true,
          termsVersion: "local-publication-1",
          validUntil: new Date(now.getTime() + 30 * 86400000).toISOString(),
          idempotencyKey: randomUUID(),
        };
        await expect(
          service.submitLocalPublication(provider, {
            ...submit,
            reviewedPublicContentHash: "0".repeat(64),
          }),
        ).rejects.toMatchObject({ code: "CATALOGUE_CHANGED" });
        const submitted = await service.submitLocalPublication(
          provider,
          submit,
        );
        expect(submitted.status).toBe("UNPUBLISHED");
        const decision = {
          revisionId: submitted.revisionId,
          grantId: submitted.grantId,
          reviewedPublicContentHash: hash,
          expectedEntryVersion: 0,
          outcome: "APPROVED",
          reason: "Reviewed exact synthetic projection",
          reviewedEvidenceAssertionIds: [],
          idempotencyKey: randomUUID(),
        };
        await expect(
          service.decideLocalPublication(provider, decision),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        const approved = await service.decideLocalPublication(
          operator,
          decision,
        );
        expect(approved).toMatchObject({
          status: "PUBLISHED",
          entryVersion: 1,
        });
        const withdraw = {
          offeringId: offering.id,
          expectedEntryVersion: 1,
          reason: "Synthetic coverage correction",
          idempotencyKey: randomUUID(),
        };
        expect(
          await service.withdrawLocalPublication(provider, withdraw),
        ).toMatchObject({ status: "WITHDRAWN", entryVersion: 2 });
        expect(
          await service.withdrawLocalPublication(provider, withdraw),
        ).toMatchObject({ created: false });
        expect(
          await tx.localPublicationGrant.count({
            where: { offeringId: offering.id, revokedAt: null },
          }),
        ).toBe(0);
        expect(
          await tx.auditEvent.count({ where: { entityId: offering.id } }),
        ).toBe(5);
        expect(
          await tx.localCatalogueCommandReceipt.count({
            where: { offeringId: offering.id },
          }),
        ).toBe(5);
        expect(
          (
            await tx.localCatalogueEntry.findUniqueOrThrow({
              where: { offeringId: offering.id },
            })
          ).currentDecisionId,
        ).toBeNull();
      });
    }, 180000);

    it("denies a global provider-admin in a different organisation and denies receipt replay after membership loss", async () => {
      flags();
      await fixture(async (tx) => {
        const { provider, organisation, membership, offering, content } =
          await seed(tx);
        const input = {
          offeringId: offering.id,
          sourceOfferingUpdatedAt: offering.updatedAt.toISOString(),
          expectedDraftVersion: 0,
          content,
          idempotencyKey: randomUUID(),
        };
        await service.saveLocalCatalogueDraft(provider, input);
        await tx.organisationMember.update({
          where: { id: membership.id },
          data: { role: "support_worker" },
        });
        await expect(
          service.saveLocalCatalogueDraft(provider, input),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        const other = await tx.organisation.create({
          data: {
            name: "Other synthetic organisation",
            organisationType: "care_provider",
          },
        });
        await tx.organisationMember.create({
          data: {
            userId: provider.id,
            organisationId: other.id,
            role: "provider_admin",
          },
        });
        await expect(
          service.saveLocalCatalogueDraft(provider, {
            ...input,
            idempotencyKey: randomUUID(),
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(
          await tx.localCatalogueDraft.count({
            where: { organisationId: organisation.id },
          }),
        ).toBe(1);
      });
    }, 180000);

    it("pins canonical evidence, requires explicit scoped review, and rejects a changed source version", async () => {
      flags();
      await fixture(async (tx) => {
        const { provider, operator, organisation, offering, content, now } =
          await seed(tx);
        const source = await tx.providerCapabilityEvidence.create({
          data: {
            organisationId: organisation.id,
            serviceType: offering.serviceType,
            geography: "Mount Druitt NSW",
            capability: "step free",
            mobilityFeatures: ["step free"],
            source: "Synthetic accessibility review",
            verificationStatus: "verified",
            permittedPurposes: ["mapable_local_public_catalogue"],
            effectiveAt: new Date(now.getTime() - 120000),
            expiresAt: new Date(now.getTime() + 2 * 86400000),
          },
        });
        Object.assign(content.coverages[0].assertions[0], {
          basis: "EVIDENCE_REVIEWED",
          sourceEvidenceId: source.id,
        });
        await service.saveLocalCatalogueDraft(provider, {
          offeringId: offering.id,
          sourceOfferingUpdatedAt: offering.updatedAt.toISOString(),
          expectedDraftVersion: 0,
          content,
          idempotencyKey: randomUUID(),
        });
        const hash = buildLocalPublicationPreview(
          organisation.name,
          content,
          now,
        ).publicContentHash;
        const submitted = await service.submitLocalPublication(provider, {
          offeringId: offering.id,
          expectedSourceUpdatedAt: offering.updatedAt.toISOString(),
          expectedEntryVersion: 0,
          expectedDraftVersion: 1,
          reviewedPublicContentHash: hash,
          providerAuthorised: true,
          termsVersion: "local-publication-1",
          validUntil: new Date(now.getTime() + 30 * 86400000).toISOString(),
          idempotencyKey: randomUUID(),
        });
        const assertion = await tx.localFeatureAssertion.findFirstOrThrow({
          where: { coverage: { revisionId: submitted.revisionId } },
        });
        expect(assertion.evidenceScopeReviewedAt).toBeNull();
        const decision = {
          revisionId: submitted.revisionId,
          grantId: submitted.grantId,
          reviewedPublicContentHash: hash,
          expectedEntryVersion: 0,
          outcome: "APPROVED",
          reason:
            "Synthetic source explicitly covers this feature and delivery option",
          reviewedEvidenceAssertionIds: [],
          idempotencyKey: randomUUID(),
        };
        await expect(
          service.decideLocalPublication(operator, decision),
        ).rejects.toMatchObject({ code: "EVIDENCE_SCOPE_REVIEW_REQUIRED" });
        await service.decideLocalPublication(operator, {
          ...decision,
          reviewedEvidenceAssertionIds: [assertion.id],
        });
        const reviewed = await tx.localFeatureAssertion.findUniqueOrThrow({
          where: { id: assertion.id },
        });
        expect(reviewed.version).toBe(2);
        expect(reviewed.evidenceScopeReceipt).toMatchObject({
          scopeApproved: true,
          organisationId: organisation.id,
          featureKey: "step free",
          sourceEvidenceVersion: 1,
          reviewedById: operator.id,
        });
        await tx.providerCapabilityEvidence.update({
          where: { id: source.id },
          data: { evidenceSummary: "Synthetic changed source" },
        });
        expect(
          (
            await tx.providerCapabilityEvidence.findUniqueOrThrow({
              where: { id: source.id },
            })
          ).localEvidenceVersion,
        ).toBe(2);
        await expect(
          service.decideLocalPublication(operator, {
            ...decision,
            expectedEntryVersion: 1,
            reviewedEvidenceAssertionIds: [assertion.id],
            idempotencyKey: randomUUID(),
          }),
        ).rejects.toMatchObject({ code: "EVIDENCE_REVIEW_REQUIRED" });
        await expect(
          tx.localFeatureAssertion.update({
            where: { id: assertion.id },
            data: { evidenceScopeReceipt: { altered: true } },
          }),
        ).rejects.toThrow();
      });
    }, 180000);
  },
);
