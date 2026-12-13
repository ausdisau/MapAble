import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import type {
  LocalCatalogueEntry,
  ProviderCapabilityEvidence,
  ProviderServiceOffering,
} from "@prisma/client";
import { z } from "zod";

import { createAuditEvent } from "@/lib/audit/audit-event-service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { getLocalConfig } from "@/lib/config/local";
import {
  assertCatalogueAuthority,
  assertCatalogueManagementEnabled,
  LocalCatalogueError,
  type CatalogueAuthorityKind,
  type CatalogueAuthorityReceipt,
} from "@/lib/local/catalogue-authority";
import {
  decideLocalPublicationSchema,
  localCatalogueDraftContentV2Schema,
  saveLocalCatalogueDraftSchema,
  submitLocalPublicationSchema,
  withdrawLocalPublicationSchema,
  LOCAL_CATALOGUE_POLICY_VERSION,
  LOCAL_REVIEWED_SOURCE_STATUSES,
  type LocalCatalogueDraftContentV2,
} from "@/lib/local/catalogue-contracts";
import {
  buildLocalPublicationPreview,
  catalogueDigest,
  LOCAL_PUBLICATION_PURPOSE,
  LOCAL_PUBLICATION_TERMS_VERSION,
  validatePublicationTerm,
} from "@/lib/local/catalogue-publication-policy";
import {
  localOfferingIdSchema,
  localStateSchema,
  normaliseLocalValue,
} from "@/lib/local/contracts";
import { prisma } from "@/lib/prisma";
import {
  getActiveBreakGlass,
  isAdminBreakGlassRequired,
} from "@/lib/security/break-glass";

type Actor = Pick<CurrentUser, "id" | "primaryRole">;
type CommandContext = {
  tx: Prisma.TransactionClient;
  offering: ProviderServiceOffering;
  organisation: {
    id: string;
    name: string;
    status: string;
    verificationStatus: string;
    organisationType: string;
  };
  entry: LocalCatalogueEntry;
  authority: CatalogueAuthorityReceipt;
};
const resultSchema = z
  .object({
    offeringId: localOfferingIdSchema,
    entryVersion: z.number().int().nonnegative(),
    status: z.enum(["UNPUBLISHED", "PUBLISHED", "SUSPENDED", "WITHDRAWN"]),
    draftVersion: z.number().int().nonnegative().optional(),
    revisionId: localOfferingIdSchema.optional(),
    grantId: localOfferingIdSchema.optional(),
    decisionId: localOfferingIdSchema.optional(),
  })
  .strict();
type CommandReceipt = z.infer<typeof resultSchema>;
type CommandResult = CommandReceipt & { created: boolean };

function conflict(
  message = "This catalogue changed. Reload it and review the current version.",
): never {
  throw new LocalCatalogueError("CATALOGUE_CHANGED", 409, message);
}
function unavailable(): never {
  throw new LocalCatalogueError(
    "NOT_FOUND",
    404,
    "This catalogue offering was not found.",
  );
}
function assertLiveSource(context: CommandContext): void {
  const { offering, organisation } = context;
  if (
    offering.deletedAt ||
    offering.status !== "active" ||
    organisation.status !== "active" ||
    organisation.organisationType !== "care_provider" ||
    organisation.verificationStatus !== "verified"
  ) {
    throw new LocalCatalogueError(
      "SOURCE_NOT_ELIGIBLE",
      409,
      "Publication requires an active offering and an active verified care-provider organisation.",
    );
  }
}
async function checkedTime(tx: Prisma.TransactionClient): Promise<Date> {
  const rows = await tx.$queryRaw<
    Array<{ now: Date }>
  >`SELECT clock_timestamp() AS now`;
  return rows[0].now;
}

async function lockOffering(
  tx: Prisma.TransactionClient,
  actor: Actor,
  offeringId: string,
  kind: CatalogueAuthorityKind,
  action: string,
): Promise<CommandContext> {
  const located = await tx.providerServiceOffering.findUnique({
    where: { id: offeringId },
    select: { organisationId: true },
  });
  if (!located) unavailable();
  await tx.$queryRaw`SELECT id FROM "Organisation" WHERE id = ${located.organisationId} FOR UPDATE`;
  const authority = await assertCatalogueAuthority(
    tx,
    actor,
    located.organisationId,
    kind,
    action,
  );
  await tx.$queryRaw`SELECT id FROM provider_service_offerings WHERE id = ${offeringId} FOR UPDATE`;
  const offering = await tx.providerServiceOffering.findUnique({
    where: { id: offeringId },
  });
  if (!offering || offering.organisationId !== located.organisationId)
    unavailable();
  const organisation = await tx.organisation.findUnique({
    where: { id: located.organisationId },
    select: {
      id: true,
      name: true,
      status: true,
      verificationStatus: true,
      organisationType: true,
    },
  });
  if (!organisation) unavailable();
  await tx.localCatalogueEntry.upsert({
    where: { offeringId },
    update: {},
    create: { offeringId, organisationId: located.organisationId },
  });
  await tx.$queryRaw`SELECT "offeringId" FROM local_catalogue_entries WHERE "offeringId" = ${offeringId} FOR UPDATE`;
  const entry = await tx.localCatalogueEntry.findUniqueOrThrow({
    where: { offeringId },
  });
  return { tx, offering, organisation, entry, authority };
}

/** Receipt, mutation and audit commit together. Replay always rechecks authority. */
async function command<
  T extends { offeringId: string; idempotencyKey: string },
>(
  actor: Actor,
  input: T,
  operation: string,
  kind: CatalogueAuthorityKind,
  work: (context: CommandContext) => Promise<CommandReceipt>,
): Promise<CommandResult> {
  assertCatalogueManagementEnabled();
  const idempotencyKeyHash = catalogueDigest([
    "local-catalogue-command-v1",
    actor.id,
    operation,
    input.idempotencyKey,
  ]);
  const requestHash = catalogueDigest(input);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const context = await lockOffering(
            tx,
            actor,
            input.offeringId,
            kind,
            operation,
          );
          const receipt = await tx.localCatalogueCommandReceipt.findUnique({
            where: {
              actorUserId_operation_idempotencyKeyHash: {
                actorUserId: actor.id,
                operation,
                idempotencyKeyHash,
              },
            },
            select: {
              requestHash: true,
              offeringId: true,
              organisationId: true,
              response: true,
            },
          });
          if (receipt) {
            if (
              receipt.requestHash !== requestHash ||
              receipt.offeringId !== input.offeringId ||
              receipt.organisationId !== context.organisation.id
            ) {
              throw new LocalCatalogueError(
                "IDEMPOTENCY_CONFLICT",
                409,
                "This save reference was used for different details.",
              );
            }
            return { ...resultSchema.parse(receipt.response), created: false };
          }
          const result = resultSchema.parse(await work(context));
          // Expiring operator scopes are rechecked after potentially waiting on locks.
          await assertCatalogueAuthority(
            tx,
            actor,
            context.organisation.id,
            kind,
            operation,
          );
          await tx.localCatalogueCommandReceipt.create({
            data: {
              actorUserId: actor.id,
              operation,
              idempotencyKeyHash,
              requestHash,
              offeringId: input.offeringId,
              organisationId: context.organisation.id,
              response: result,
            },
          });
          await createAuditEvent({
            actorUserId: actor.id,
            actorRole: kind === "provider" ? "provider_admin" : "mapable_admin",
            action: `local.catalogue.${operation}`,
            entityType: "LocalCatalogueEntry",
            entityId: input.offeringId,
            organisationId: context.organisation.id,
            metadata: { ...result, authority: context.authority },
            tx,
          });
          return { ...result, created: true };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 5000,
          timeout: 20000,
        },
      );
    } catch (error) {
      // A concurrent command in another offering may use this actor/key. Re-run
      // once in a fresh transaction so a unique race is resolved as a safe replay.
      if (
        attempt === 0 &&
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "P2002"
      )
        continue;
      throw error;
    }
  }
  throw new LocalCatalogueError(
    "COMMAND_RETRY",
    409,
    "Reload this catalogue and retry the command.",
  );
}

export async function saveLocalCatalogueDraft(actor: Actor, raw: unknown) {
  const input = saveLocalCatalogueDraftSchema.parse(raw);
  return command(
    actor,
    input,
    "draft_saved",
    "provider",
    async ({ tx, offering, entry }) => {
      if (offering.updatedAt.toISOString() !== input.sourceOfferingUpdatedAt)
        conflict();
      const existing = await tx.localCatalogueDraft.findUnique({
        where: { offeringId: offering.id },
      });
      if ((existing?.version ?? 0) !== input.expectedDraftVersion) conflict();
      const draft = await tx.localCatalogueDraft.upsert({
        where: { offeringId: offering.id },
        create: {
          offeringId: offering.id,
          organisationId: offering.organisationId,
          sourceOfferingUpdatedAt: offering.updatedAt,
          contentSchemaVersion: 2,
          content: input.content,
          updatedById: actor.id,
        },
        update: {
          version: { increment: 1 },
          contentSchemaVersion: 2,
          sourceOfferingUpdatedAt: offering.updatedAt,
          content: input.content,
          updatedById: actor.id,
        },
      });
      return {
        offeringId: offering.id,
        entryVersion: entry.version,
        status: entry.status,
        draftVersion: draft.version,
      };
    },
  );
}

function assertEvidenceSource(
  evidence: ProviderCapabilityEvidence | undefined,
  organisationId: string,
  serviceTypeKey: string,
  now: Date,
  expiresAt?: string | null,
  expectedVersion?: number | null,
): ProviderCapabilityEvidence {
  if (
    !evidence ||
    evidence.organisationId !== organisationId ||
    normaliseLocalValue(evidence.serviceType) !== serviceTypeKey ||
    !(LOCAL_REVIEWED_SOURCE_STATUSES as readonly string[]).includes(
      evidence.verificationStatus,
    ) ||
    !evidence.permittedPurposes.includes(LOCAL_PUBLICATION_PURPOSE) ||
    evidence.revokedAt ||
    evidence.disputedAt ||
    !evidence.expiresAt ||
    evidence.effectiveAt > now ||
    evidence.expiresAt <= now ||
    (expiresAt && new Date(expiresAt) > evidence.expiresAt) ||
    (expectedVersion != null &&
      evidence.localEvidenceVersion !== expectedVersion)
  ) {
    throw new LocalCatalogueError(
      "EVIDENCE_REVIEW_REQUIRED",
      409,
      "An evidence reference changed, expired, or is not approved for this service and public purpose. Review the source.",
    );
  }
  return evidence;
}

export async function submitLocalPublication(actor: Actor, raw: unknown) {
  const input = submitLocalPublicationSchema.parse(raw);
  return command(
    actor,
    input,
    "publication_submitted",
    "provider",
    async (context) => {
      const { tx, offering, entry, organisation, authority } = context;
      assertLiveSource(context);
      if (
        entry.version !== input.expectedEntryVersion ||
        offering.updatedAt.toISOString() !== input.expectedSourceUpdatedAt
      )
        conflict();
      const draft = await tx.localCatalogueDraft.findUnique({
        where: { offeringId: offering.id },
      });
      if (
        !draft ||
        draft.version !== input.expectedDraftVersion ||
        draft.sourceOfferingUpdatedAt.getTime() !== offering.updatedAt.getTime()
      )
        conflict();
      const content = localCatalogueDraftContentV2Schema.parse(draft.content);
      const evidenceIds = [
        ...new Set(
          content.coverages.flatMap((c) =>
            c.assertions.flatMap((a) =>
              a.sourceEvidenceId ? [a.sourceEvidenceId] : [],
            ),
          ),
        ),
      ].sort();
      if (evidenceIds.length)
        await tx.$queryRaw(Prisma.sql`
      SELECT id FROM provider_capability_evidence WHERE "organisationId" = ${organisation.id}
      AND id IN (${Prisma.join(evidenceIds)}) ORDER BY id COLLATE "C" FOR UPDATE
    `);
      const now = await checkedTime(tx);
      const preview = buildLocalPublicationPreview(
        organisation.name,
        content,
        now,
      );
      if (!preview.valid)
        throw new LocalCatalogueError(
          "PUBLICATION_INCOMPLETE",
          400,
          preview.errors.slice(0, 8).join(" "),
        );
      if (preview.publicContentHash !== input.reviewedPublicContentHash)
        conflict(
          "The public preview changed. Review it again before authorising publication.",
        );
      if (input.termsVersion !== LOCAL_PUBLICATION_TERMS_VERSION) {
        throw new LocalCatalogueError(
          "TERMS_REVIEW_REQUIRED",
          409,
          "Review the current publication terms before submitting.",
        );
      }
      const validUntil = validatePublicationTerm(input.validUntil, now);
      const evidence = evidenceIds.length
        ? await tx.providerCapabilityEvidence.findMany({
            where: { id: { in: evidenceIds }, organisationId: organisation.id },
          })
        : [];
      const byId = new Map(evidence.map((item) => [item.id, item]));
      const serviceTypeKey = normaliseLocalValue(
        preview.content.serviceTypeLabel,
      );
      const last = await tx.localOfferingRevision.findFirst({
        where: { offeringId: offering.id },
        orderBy: { revisionNumber: "desc" },
        select: { revisionNumber: true },
      });
      if (
        await tx.localOfferingRevision.findUnique({
          where: {
            offeringId_sourceDraftVersion: {
              offeringId: offering.id,
              sourceDraftVersion: draft.version,
            },
          },
          select: { id: true },
        })
      ) {
        conflict(
          "This draft version was already submitted. Save a new revision to submit new permission.",
        );
      }
      const revision = await tx.localOfferingRevision.create({
        data: {
          offeringId: offering.id,
          organisationId: organisation.id,
          revisionNumber: (last?.revisionNumber ?? 0) + 1,
          sourceDraftVersion: draft.version,
          organisationName: preview.content.organisationName,
          title: preview.content.title,
          description: preview.content.description,
          serviceTypeLabel: preview.content.serviceTypeLabel,
          serviceTypeKey,
          publicContentHash: preview.publicContentHash,
          sourceOfferingUpdatedAt: offering.updatedAt,
          submittedById: actor.id,
          submittedAt: now,
        },
      });
      const coverageRows: Prisma.LocalCoverageCreateManyInput[] = [];
      const assertionRows: Prisma.LocalFeatureAssertionCreateManyInput[] = [];
      for (const coverage of preview.content.coverages) {
        const coverageId = `lcov_${randomUUID().replaceAll("-", "")}`;
        coverageRows.push({
          id: coverageId,
          revisionId: revision.id,
          offeringId: offering.id,
          organisationId: organisation.id,
          coverageKey: coverage.coverageKey,
          suburbKey: coverage.suburb,
          stateCode: coverage.state ?? "",
          sourceLabel: coverage.sourceLabel,
          scopeLabel: coverage.scopeLabel,
          deliveryMode: coverage.deliveryMode,
          assertedAt: new Date(coverage.assertedAt!),
          validFrom: new Date(coverage.validFrom!),
          expiresAt: new Date(coverage.expiresAt!),
        });
        for (const assertion of coverage.assertions) {
          const source =
            assertion.basis === "EVIDENCE_REVIEWED"
              ? assertEvidenceSource(
                  byId.get(assertion.sourceEvidenceId!),
                  organisation.id,
                  serviceTypeKey,
                  now,
                  assertion.expiresAt,
                )
              : undefined;
          assertionRows.push({
            id: `las_${randomUUID().replaceAll("-", "")}`,
            coverageId,
            organisationId: organisation.id,
            kind: assertion.kind,
            featureKey: assertion.featureKey,
            label: assertion.label,
            value: assertion.value,
            basis: assertion.basis,
            assertedAt: assertion.assertedAt
              ? new Date(assertion.assertedAt)
              : null,
            validFrom: assertion.validFrom
              ? new Date(assertion.validFrom)
              : null,
            expiresAt: assertion.expiresAt
              ? new Date(assertion.expiresAt)
              : null,
            sourceEvidenceId: source?.id ?? null,
            expectedEvidenceVersion: source?.localEvidenceVersion ?? null,
            // Only an operator can assign the initial scope receipt before approval.
          });
        }
      }
      // Bounded batches avoid parameter limits and a database round trip per claim.
      for (let i = 0; i < coverageRows.length; i += 250) {
        await tx.localCoverage.createMany({
          data: coverageRows.slice(i, i + 250),
        });
      }
      for (let i = 0; i < assertionRows.length; i += 250) {
        await tx.localFeatureAssertion.createMany({
          data: assertionRows.slice(i, i + 250),
        });
      }
      const grant = await tx.localPublicationGrant.create({
        data: {
          revisionId: revision.id,
          offeringId: offering.id,
          organisationId: organisation.id,
          publicContentHash: revision.publicContentHash,
          termsVersion: input.termsVersion,
          authorisedById: actor.id,
          authorityReceipt: { ...authority },
          authorisedAt: now,
          validFrom: now,
          validUntil,
        },
      });
      return {
        offeringId: offering.id,
        entryVersion: entry.version,
        status: entry.status,
        draftVersion: draft.version,
        revisionId: revision.id,
        grantId: grant.id,
      };
    },
  );
}

const revisionInclude = {
  coverages: {
    orderBy: { coverageKey: "asc" as const },
    include: {
      assertions: {
        orderBy: [{ kind: "asc" as const }, { featureKey: "asc" as const }],
      },
    },
  },
} satisfies Prisma.LocalOfferingRevisionInclude;
type FullRevision = Prisma.LocalOfferingRevisionGetPayload<{
  include: typeof revisionInclude;
}>;

function revisionContent(
  revision: FullRevision,
): LocalCatalogueDraftContentV2 & { organisationName: string } {
  return {
    version: 2,
    organisationName: revision.organisationName,
    title: revision.title,
    description: revision.description,
    serviceTypeLabel: revision.serviceTypeLabel,
    coverages: revision.coverages.map((coverage) => ({
      coverageKey: coverage.coverageKey,
      suburb: coverage.suburbKey,
      ...(coverage.stateCode
        ? { state: localStateSchema.parse(coverage.stateCode) }
        : {}),
      sourceLabel: coverage.sourceLabel,
      scopeLabel: coverage.scopeLabel,
      deliveryMode: coverage.deliveryMode,
      assertedAt: coverage.assertedAt.toISOString(),
      validFrom: coverage.validFrom.toISOString(),
      expiresAt: coverage.expiresAt.toISOString(),
      assertions: coverage.assertions.map((assertion) => ({
        kind: assertion.kind,
        featureKey: assertion.featureKey,
        label: assertion.label,
        value: assertion.value,
        basis: assertion.basis,
        assertedAt: assertion.assertedAt?.toISOString() ?? null,
        validFrom: assertion.validFrom?.toISOString() ?? null,
        expiresAt: assertion.expiresAt?.toISOString() ?? null,
        sourceEvidenceId: assertion.sourceEvidenceId,
      })),
    })),
  };
}

async function lockRevisionFacts(
  tx: Prisma.TransactionClient,
  revisionId: string,
) {
  await tx.$queryRaw`SELECT id FROM local_coverages WHERE "revisionId" = ${revisionId} ORDER BY id COLLATE "C" FOR UPDATE`;
  await tx.$queryRaw`SELECT a.id FROM local_feature_assertions a JOIN local_coverages c ON c.id = a."coverageId" WHERE c."revisionId" = ${revisionId} ORDER BY a.id COLLATE "C" FOR UPDATE OF a`;
  await tx.$queryRaw`SELECT e.id FROM provider_capability_evidence e WHERE e.id IN (
    SELECT a."sourceEvidenceId" FROM local_feature_assertions a JOIN local_coverages c ON c.id = a."coverageId" WHERE c."revisionId" = ${revisionId}
  ) ORDER BY e.id COLLATE "C" FOR UPDATE`;
}

export async function decideLocalPublication(actor: Actor, raw: unknown) {
  assertCatalogueManagementEnabled();
  const parsed = decideLocalPublicationSchema.parse(raw);
  const located = await prisma.localOfferingRevision.findUnique({
    where: { id: parsed.revisionId },
    select: { offeringId: true },
  });
  if (!located) unavailable();
  const input = { ...parsed, offeringId: located.offeringId };
  return command(
    actor,
    input,
    "publication_decided",
    "operator",
    async (context) => {
      const { tx, offering, entry, authority } = context;
      if (entry.version !== input.expectedEntryVersion) conflict();
      await tx.$queryRaw`SELECT id FROM local_publication_grants WHERE id = ${input.grantId}
        AND "offeringId" = ${offering.id} AND "organisationId" = ${offering.organisationId} FOR UPDATE`;
      await lockRevisionFacts(tx, input.revisionId);
      const now = await checkedTime(tx);
      const grant = await tx.localPublicationGrant.findFirst({
        where: {
          id: input.grantId,
          offeringId: offering.id,
          organisationId: offering.organisationId,
        },
      });
      const revision = await tx.localOfferingRevision.findUnique({
        where: { id: input.revisionId },
        include: revisionInclude,
      });
      if (
        !grant ||
        !revision ||
        grant.offeringId !== offering.id ||
        grant.organisationId !== offering.organisationId ||
        grant.revisionId !== revision.id ||
        grant.publicContentHash !== revision.publicContentHash ||
        revision.publicContentHash !== input.reviewedPublicContentHash
      )
        conflict();
      if (
        grant.revokedAt ||
        grant.validFrom > now ||
        grant.validUntil <= now ||
        grant.channel !== "mapable_local" ||
        grant.purpose !== "public_catalogue"
      ) {
        throw new LocalCatalogueError(
          "PUBLICATION_PERMISSION_EXPIRED",
          409,
          "Provider permission is no longer current. A new authorisation is needed.",
        );
      }
      const evidenceAssertions = revision.coverages.flatMap((c) =>
        c.assertions
          .filter((a) => a.basis === "EVIDENCE_REVIEWED")
          .map((a) => ({ assertion: a, coverage: c })),
      );
      if (input.outcome === "APPROVED") {
        assertLiveSource(context);
        const preview = buildLocalPublicationPreview(
          revision.organisationName,
          revisionContent(revision),
          now,
        );
        if (!preview.valid)
          conflict(
            "The submitted coverage or evidence expired or is incomplete. Request a new revision.",
          );
        const reviewedIds = new Set(input.reviewedEvidenceAssertionIds);
        if (
          reviewedIds.size !== input.reviewedEvidenceAssertionIds.length ||
          reviewedIds.size !== evidenceAssertions.length ||
          evidenceAssertions.some(
            ({ assertion }) => !reviewedIds.has(assertion.id),
          )
        ) {
          throw new LocalCatalogueError(
            "EVIDENCE_SCOPE_REVIEW_REQUIRED",
            400,
            "Explicitly review each evidence association and its exact service, feature and delivery scope.",
          );
        }
        const sourceIds = [
          ...new Set(
            evidenceAssertions.map(
              ({ assertion }) => assertion.sourceEvidenceId!,
            ),
          ),
        ];
        const sources = sourceIds.length
          ? await tx.providerCapabilityEvidence.findMany({
              where: {
                id: { in: sourceIds },
                organisationId: offering.organisationId,
              },
            })
          : [];
        const sourceMap = new Map(sources.map((source) => [source.id, source]));
        const initialReceipts: Prisma.Sql[] = [];
        for (const { assertion, coverage } of evidenceAssertions) {
          if (
            coverage.revokedAt ||
            coverage.disputedAt ||
            assertion.revokedAt ||
            assertion.disputedAt
          )
            conflict("A submitted scope or claim was withdrawn or disputed.");
          const source = assertEvidenceSource(
            sourceMap.get(assertion.sourceEvidenceId!),
            offering.organisationId,
            revision.serviceTypeKey,
            now,
            assertion.expiresAt?.toISOString(),
            assertion.expectedEvidenceVersion,
          );
          if (!assertion.evidenceScopeReviewedAt) {
            const receipt = {
              version: 1,
              scopeApproved: true,
              policyVersion: LOCAL_CATALOGUE_POLICY_VERSION,
              organisationId: offering.organisationId,
              offeringId: offering.id,
              revisionId: revision.id,
              coverageId: coverage.id,
              serviceTypeKey: revision.serviceTypeKey,
              sourceServiceTypeKey: normaliseLocalValue(source.serviceType),
              featureKind: assertion.kind,
              featureKey: assertion.featureKey,
              sourceEvidenceId: source.id,
              sourceEvidenceVersion: source.localEvidenceVersion,
              sourceServiceType: source.serviceType,
              sourceVerificationStatus: source.verificationStatus,
              sourceGeography: source.geography,
              permittedPurpose: LOCAL_PUBLICATION_PURPOSE,
              reviewedById: actor.id,
            };
            initialReceipts.push(
              Prisma.sql`(${assertion.id}::text, ${JSON.stringify(receipt)}::jsonb)`,
            );
          }
        }
        for (let i = 0; i < initialReceipts.length; i += 250) {
          await tx.$executeRaw(Prisma.sql`
          UPDATE local_feature_assertions AS assertion
          SET "evidenceScopeReviewedAt" = ${now}, "evidenceScopeReviewerId" = ${actor.id},
              "evidenceScopeReceipt" = reviewed.receipt, version = assertion.version + 1
          FROM (VALUES ${Prisma.join(initialReceipts.slice(i, i + 250))}) AS reviewed(id, receipt)
          WHERE assertion.id = reviewed.id AND assertion."evidenceScopeReviewedAt" IS NULL
        `);
        }
        if (
          revision.coverages.some(
            (c) =>
              c.revokedAt ||
              c.disputedAt ||
              c.assertions.some((a) => a.revokedAt || a.disputedAt),
          )
        )
          conflict("A submitted scope or claim was withdrawn or disputed.");
      }
      const decision = await tx.localPublicationDecision.create({
        data: {
          grantId: grant.id,
          revisionId: revision.id,
          offeringId: offering.id,
          organisationId: offering.organisationId,
          outcome: input.outcome,
          publicContentHash: revision.publicContentHash,
          reviewerId: actor.id,
          authorityReceipt: { ...authority },
          policyVersion: LOCAL_CATALOGUE_POLICY_VERSION,
          reason: input.reason,
          decidedAt: now,
          validUntil: input.outcome === "APPROVED" ? grant.validUntil : null,
        },
      });
      const updated = await tx.localCatalogueEntry.update({
        where: { offeringId: offering.id },
        data: {
          version: { increment: 1 },
          ...(input.outcome === "APPROVED"
            ? {
                status: "PUBLISHED",
                currentDecisionId: decision.id,
                withdrawnAt: null,
                suspensionReason: null,
              }
            : {}),
        },
      });
      return {
        offeringId: offering.id,
        entryVersion: updated.version,
        status: updated.status,
        revisionId: revision.id,
        grantId: grant.id,
        decisionId: decision.id,
      };
    },
  );
}

export async function withdrawLocalPublication(actor: Actor, raw: unknown) {
  const input = withdrawLocalPublicationSchema.parse(raw);
  return command(
    actor,
    input,
    "publication_withdrawn",
    "provider",
    async ({ tx, offering, entry }) => {
      if (entry.version !== input.expectedEntryVersion) conflict();
      await tx.$queryRaw`SELECT id FROM local_publication_grants WHERE "offeringId" = ${offering.id} ORDER BY id COLLATE "C" FOR UPDATE`;
      const now = await checkedTime(tx);
      await tx.localPublicationGrant.updateMany({
        where: { offeringId: offering.id, revokedAt: null },
        data: {
          revokedAt: now,
          revokedById: actor.id,
          revocationReason: input.reason,
          version: { increment: 1 },
        },
      });
      const updated = await tx.localCatalogueEntry.update({
        where: { offeringId: offering.id },
        data: {
          status: "WITHDRAWN",
          version: { increment: 1 },
          currentDecisionId: null,
          withdrawnAt: now,
        },
      });
      return {
        offeringId: offering.id,
        entryVersion: updated.version,
        status: updated.status,
      };
    },
  );
}

export async function suspendLocalPublication(actor: Actor, raw: unknown) {
  const input = withdrawLocalPublicationSchema.parse(raw);
  return command(
    actor,
    input,
    "suspend",
    "operator",
    async ({ tx, offering, entry }) => {
      if (entry.version !== input.expectedEntryVersion) conflict();
      const updated = await tx.localCatalogueEntry.update({
        where: { offeringId: offering.id },
        data: {
          status: "SUSPENDED",
          version: { increment: 1 },
          suspensionReason: input.reason,
        },
      });
      return {
        offeringId: offering.id,
        entryVersion: updated.version,
        status: updated.status,
      };
    },
  );
}

export const localCatalogueListSchema = z
  .object({
    organisationId: localOfferingIdSchema,
    cursor: localOfferingIdSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    status: z
      .enum(["UNPUBLISHED", "PUBLISHED", "SUSPENDED", "WITHDRAWN"])
      .optional(),
  })
  .strict();

async function scopedRead<T>(
  actor: Actor,
  organisationId: string,
  kind: CatalogueAuthorityKind,
  read: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  assertCatalogueManagementEnabled();
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Organisation" WHERE id = ${organisationId} FOR UPDATE`;
      await assertCatalogueAuthority(tx, actor, organisationId, kind, "read");
      return read(tx);
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5000,
      timeout: 15000,
    },
  );
}

export async function listLocalCatalogue(
  actor: Actor,
  raw: unknown,
  kind: CatalogueAuthorityKind = "provider",
) {
  const input = localCatalogueListSchema.parse(raw);
  return scopedRead(actor, input.organisationId, kind, async (tx) => {
    const rows = await tx.providerServiceOffering.findMany({
      where: {
        organisationId: input.organisationId,
        deletedAt: null,
        ...(input.cursor ? { id: { gt: input.cursor } } : {}),
        ...(input.status === "UNPUBLISHED"
          ? {
              OR: [
                { localCatalogueEntry: { is: null } },
                {
                  localCatalogueEntry: {
                    is: { status: "UNPUBLISHED" as const },
                  },
                },
              ],
            }
          : input.status
            ? { localCatalogueEntry: { is: { status: input.status } } }
            : {}),
      },
      orderBy: { id: "asc" },
      take: input.limit + 1,
      select: {
        id: true,
        title: true,
        updatedAt: true,
        localCatalogueEntry: {
          select: {
            status: true,
            version: true,
            draft: { select: { version: true } },
          },
        },
      },
    });
    const hasMore = rows.length > input.limit;
    const selected = rows.slice(0, input.limit);
    return {
      offerings: selected.map((row) => ({
        offeringId: row.id,
        title: row.title,
        sourceOfferingUpdatedAt: row.updatedAt.toISOString(),
        status: row.localCatalogueEntry?.status ?? "UNPUBLISHED",
        entryVersion: row.localCatalogueEntry?.version ?? 0,
        draftVersion: row.localCatalogueEntry?.draft?.version ?? 0,
      })),
      nextCursor: hasMore ? selected[selected.length - 1].id : null,
      hasMore,
    };
  });
}

function initialDraft(
  offering: ProviderServiceOffering,
): LocalCatalogueDraftContentV2 {
  // Legacy arrays have no scoped declaration dates. Never invent fresh evidence
  // or combine capabilities across sites when preparing a private editing draft.
  // Core did not bound serviceType length. An incompatible initial label stays
  // incomplete for provider correction; the source value is never truncated.
  const serviceTypeLabel =
    localCatalogueDraftContentV2Schema.shape.serviceTypeLabel.safeParse(
      offering.serviceType,
    );
  return {
    version: 2,
    title: offering.title,
    description: offering.description,
    serviceTypeLabel: serviceTypeLabel.success ? serviceTypeLabel.data : "",
    coverages: [],
  };
}

function evidenceSummary(source: ProviderCapabilityEvidence) {
  return {
    id: source.id,
    label: source.source,
    source: source.source,
    serviceType: source.serviceType,
    geography: source.geography,
    status: source.verificationStatus,
    permittedPurposes: source.permittedPurposes,
    effectiveAt: source.effectiveAt.toISOString(),
    expiresAt: source.expiresAt?.toISOString() ?? null,
    localEvidenceVersion: source.localEvidenceVersion,
    capability: source.capability,
    communicationSupport: source.communicationSupport,
    mobilityFeatures: source.mobilityFeatures,
    revoked: Boolean(source.revokedAt),
    disputed: Boolean(source.disputedAt),
  };
}

export async function getLocalCatalogueDetail(
  actor: Actor,
  offeringId: string,
  organisationId: string,
  kind: CatalogueAuthorityKind = "provider",
) {
  localOfferingIdSchema.parse(offeringId);
  localOfferingIdSchema.parse(organisationId);
  return scopedRead(actor, organisationId, kind, async (tx) => {
    const offering = await tx.providerServiceOffering.findFirst({
      where: { id: offeringId, organisationId, deletedAt: null },
    });
    if (!offering) unavailable();
    const [organisation, entry, draft, pending, evidence] = await Promise.all([
      tx.organisation.findUniqueOrThrow({
        where: { id: organisationId },
        select: {
          name: true,
          status: true,
          verificationStatus: true,
          organisationType: true,
        },
      }),
      tx.localCatalogueEntry.findUnique({ where: { offeringId } }),
      tx.localCatalogueDraft.findUnique({ where: { offeringId } }),
      tx.localPublicationGrant.findFirst({
        where: {
          offeringId,
          revokedAt: null,
          decisions: { none: { outcome: "APPROVED" } },
        },
        orderBy: [{ authorisedAt: "desc" }, { id: "desc" }],
        include: {
          revision: { include: revisionInclude },
          decisions: {
            orderBy: [{ decidedAt: "desc" }, { id: "desc" }],
            take: 1,
            select: { outcome: true, decidedAt: true, reason: true },
          },
        },
      }),
      tx.providerCapabilityEvidence.findMany({
        where: { organisationId },
        orderBy: { id: "asc" },
        take: 51,
      }),
    ]);
    const content = draft
      ? localCatalogueDraftContentV2Schema.parse(draft.content)
      : initialDraft(offering);
    const now = await checkedTime(tx);
    const current = entry?.currentDecisionId
      ? await tx.localPublicationDecision.findUnique({
          where: { id: entry.currentDecisionId },
          include: {
            grant: { include: { revision: { include: revisionInclude } } },
          },
        })
      : null;
    const sourceIds =
      pending?.revision.coverages.flatMap((c) =>
        c.assertions.flatMap((a) =>
          a.sourceEvidenceId ? [a.sourceEvidenceId] : [],
        ),
      ) ?? [];
    const reviewSources =
      kind === "operator" && sourceIds.length
        ? await tx.providerCapabilityEvidence.findMany({
            where: { id: { in: sourceIds }, organisationId },
          })
        : [];
    const sourceMap = new Map(
      reviewSources.map((s) => [s.id, evidenceSummary(s)]),
    );
    const visibilityReasons: string[] = [];
    const config = getLocalConfig();
    if (!config.enabled || config.catalogueMode !== "persistent")
      visibilityReasons.push("The persistent public catalogue is not enabled.");
    if (
      entry?.status !== "PUBLISHED" ||
      !current ||
      current.outcome !== "APPROVED"
    )
      visibilityReasons.push(
        "This offering does not have an active publication approval.",
      );
    if (offering.status !== "active" || offering.deletedAt)
      visibilityReasons.push("The source offering is inactive.");
    if (
      organisation.status !== "active" ||
      organisation.verificationStatus !== "verified" ||
      organisation.organisationType !== "care_provider"
    ) {
      visibilityReasons.push(
        "The organisation is not an active verified care provider.",
      );
    }
    if (
      current &&
      (current.grant.revokedAt ||
        current.grant.validFrom > now ||
        current.grant.validUntil <= now ||
        !current.validUntil ||
        current.validUntil <= now)
    )
      visibilityReasons.push(
        "Publication permission or approval has expired or been withdrawn.",
      );
    if (
      current &&
      !current.grant.revision.coverages.some(
        (c) =>
          !c.revokedAt &&
          !c.disputedAt &&
          c.validFrom <= now &&
          c.expiresAt > now,
      )
    ) {
      visibilityReasons.push(
        "There is no current service coverage declaration.",
      );
    }
    return {
      offeringId,
      organisationId,
      sourceOfferingUpdatedAt: offering.updatedAt.toISOString(),
      status: entry?.status ?? "UNPUBLISHED",
      entryVersion: entry?.version ?? 0,
      draftVersion: draft?.version ?? 0,
      content,
      preview: buildLocalPublicationPreview(organisation.name, content, now),
      termsVersion: LOCAL_PUBLICATION_TERMS_VERSION,
      publicationVisibility: {
        visible: visibilityReasons.length === 0,
        reasons: visibilityReasons,
        permissionExpiresAt: current?.grant.validUntil.toISOString() ?? null,
      },
      currentPublic: current
        ? {
            organisationName: current.grant.revision.organisationName,
            revisionId: current.revisionId,
            content: revisionContent(current.grant.revision),
          }
        : null,
      pendingGrant: pending
        ? {
            id: pending.id,
            revisionId: pending.revisionId,
            publicContentHash: pending.publicContentHash,
            validUntil: pending.validUntil.toISOString(),
            content: revisionContent(pending.revision),
            reviewStatus: pending.decisions[0]?.outcome ?? "AWAITING_REVIEW",
            ...(kind === "operator"
              ? { previousDecisionReason: pending.decisions[0]?.reason ?? null }
              : {}),
            assertions: pending.revision.coverages.flatMap((c) =>
              c.assertions.map((a) => ({
                id: a.id,
                kind: a.kind,
                featureKey: a.featureKey,
                coverageId: c.id,
                scopeLabel: c.scopeLabel,
                suburb: c.suburbKey,
                state: c.stateCode || null,
                basis: a.basis,
                sourceEvidenceId: a.sourceEvidenceId,
                expectedEvidenceVersion: a.expectedEvidenceVersion,
                ...(kind === "operator"
                  ? {
                      source: a.sourceEvidenceId
                        ? (sourceMap.get(a.sourceEvidenceId) ?? null)
                        : null,
                    }
                  : {}),
              })),
            ),
          }
        : null,
      evidenceSources: evidence.slice(0, 50).map(evidenceSummary),
      hasMoreEvidenceSources: evidence.length > 50,
    };
  });
}

export async function listLocalCatalogueOrganisations(
  actor: Actor,
  kind: CatalogueAuthorityKind,
  raw: unknown = {},
) {
  assertCatalogueManagementEnabled();
  const input = z
    .object({
      cursor: localOfferingIdSchema.optional(),
      limit: z.coerce.number().int().min(1).max(50).default(20),
    })
    .strict()
    .parse(raw);
  const user = await prisma.user.findUnique({
    where: { id: actor.id },
    select: { primaryRole: true },
  });
  if (!user)
    throw new LocalCatalogueError("UNAUTHORIZED", 401, "Sign in to MapAble.");
  let ids: string[] | undefined;
  if (kind === "provider") {
    const memberships = await prisma.organisationMember.findMany({
      where: {
        userId: actor.id,
        role: "provider_admin",
        ...(input.cursor ? { organisationId: { gt: input.cursor } } : {}),
      },
      orderBy: { organisationId: "asc" },
      take: input.limit + 1,
      select: { organisationId: true },
    });
    ids = memberships.map((m) => m.organisationId);
  } else {
    if (user.primaryRole !== "mapable_admin")
      throw new LocalCatalogueError(
        "FORBIDDEN",
        403,
        "Catalogue review requires a MapAble operator.",
      );
    if (isAdminBreakGlassRequired()) {
      const active = getActiveBreakGlass(actor.id);
      ids =
        active?.organisationId &&
        [
          "tenant_write",
          "incident_response",
          "security_investigation",
        ].includes(active.purpose)
          ? [active.organisationId]
          : [];
    }
  }
  const rows = await prisma.organisation.findMany({
    where: {
      ...(ids
        ? { id: { in: ids, ...(input.cursor ? { gt: input.cursor } : {}) } }
        : input.cursor
          ? { id: { gt: input.cursor } }
          : {}),
    },
    orderBy: { id: "asc" },
    take: input.limit + 1,
    select: { id: true, name: true },
  });
  const hasMore = rows.length > input.limit;
  const organisations = rows.slice(0, input.limit);
  return {
    organisations,
    hasMore,
    nextCursor: hasMore ? organisations[organisations.length - 1].id : null,
  };
}
