import { createHash } from "node:crypto";

import { Prisma, type MapAbleUserRole } from "@prisma/client";

import type { CurrentUser } from "@/lib/auth/current-user";
import { createCareRequest } from "@/lib/care/care-request-service";
import type { LocalCareRequestResult } from "@/lib/care/local-request-contract";
import {
  canCreateLocalCareRequest,
  LocalCareRequestError,
} from "@/lib/care/local-request-service";
import { getLocalConfig } from "@/lib/config/local";
import {
  localCareRequestV2Schema,
  type LocalCareRequestV2,
} from "@/lib/local/catalogue-contracts";
import { getPersistentLocalOfferingForRequest } from "@/lib/local/catalogue-query";
import {
  LocalCatalogueTokenError,
  verifyLocalReviewToken,
} from "@/lib/local/catalogue-tokens";
import { normaliseLocalValue } from "@/lib/local/contracts";
import { prisma } from "@/lib/prisma";

type LocalActor = Pick<CurrentUser, "id" | "primaryRole" | "roles">;

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** Receipt identity is stable across token refresh. It binds the immutable
 * source, mandatory criteria and participant text, never the token signature. */
export function localCareV2CommandIdentity(
  actorId: string,
  input: LocalCareRequestV2,
) {
  return {
    requestId: `local_${digest([actorId, input.idempotencyKey])}`,
    requestHash: digest({
      version: 2,
      source: {
        offeringId: input.source.offeringId,
        revisionId: input.source.revisionId,
        coverageId: input.source.coverageId,
        publicationVersion: input.source.publicationVersion,
        publicContentHash: input.source.publicContentHash,
      },
      suburb: normaliseLocalValue(input.suburb),
      state: input.state ?? null,
      serviceType: input.searchCriteria.serviceType
        ? normaliseLocalValue(input.searchCriteria.serviceType)
        : null,
      accessFeatures: [
        ...new Set(
          input.searchCriteria.accessFeatures.map(normaliseLocalValue),
        ),
      ].sort(),
      communicationCapabilities: [
        ...new Set(
          input.searchCriteria.communicationCapabilities.map(
            normaliseLocalValue,
          ),
        ),
      ].sort(),
      deliveryMode: input.deliveryMode ?? null,
      requestType: input.requestType,
      title: input.title,
      description: input.description,
      reviewed: input.reviewed,
    }),
  };
}

const receiptSelect = {
  id: true,
  participantId: true,
  status: true,
  intakeMetadata: true,
  assignedOrganisationId: true,
  bookingId: true,
  shareAccessibility: true,
  careBooking: { select: { id: true } },
} satisfies Prisma.CareRequestSelect;
type Receipt = Prisma.CareRequestGetPayload<{ select: typeof receiptSelect }>;

function replay(
  existing: Receipt,
  actorId: string,
  requestHash: string,
): LocalCareRequestResult {
  const metadata = existing.intakeMetadata;
  if (
    existing.participantId !== actorId ||
    !metadata ||
    typeof metadata !== "object" ||
    Array.isArray(metadata) ||
    metadata.source !== "mapable_local" ||
    metadata.version !== 2 ||
    metadata.requestHash !== requestHash
  ) {
    throw new LocalCareRequestError(
      "IDEMPOTENCY_CONFLICT",
      409,
      "This save reference was already used for different details. Review your draft and try again.",
    );
  }
  if (
    existing.status !== "draft" ||
    existing.assignedOrganisationId !== null ||
    existing.bookingId !== null ||
    existing.careBooking !== null ||
    existing.shareAccessibility
  ) {
    throw new LocalCareRequestError(
      "REQUEST_ALREADY_PROGRESSING",
      409,
      "This request has moved beyond a private draft. Review it in Care.",
      existing.id,
    );
  }
  return { request: { id: existing.id, status: "draft" }, created: false };
}

function stale(): never {
  throw new LocalCareRequestError(
    "REVIEW_REFRESH_REQUIRED",
    409,
    "The service or evidence changed. Refresh the service review; your draft text can be kept.",
  );
}

/** Lock in the same order as publication writers. These locks block revocation,
 * source edits and actor role removal; a new SQL statement checks time AFTER waits. */
export async function lockLocalCareCatalogueScope(
  tx: Prisma.TransactionClient,
  actor: LocalActor,
  input: LocalCareRequestV2,
  grantId: string,
) {
  const organisations = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT organisation.id FROM "Organisation" AS organisation
    JOIN provider_service_offerings AS offering ON offering."organisationId" = organisation.id
    WHERE offering.id = ${input.source.offeringId} FOR UPDATE OF organisation
  `);
  if (organisations.length !== 1) stale();
  const users = await tx.$queryRaw<
    Array<{ id: string; primaryRole: MapAbleUserRole }>
  >(Prisma.sql`
    SELECT id, "primaryRole" FROM "User" WHERE id = ${actor.id} FOR UPDATE
  `);
  const roles = await tx.$queryRaw<Array<{ role: MapAbleUserRole }>>(Prisma.sql`
    SELECT role FROM "UserRoleAssignment" WHERE "userId" = ${actor.id} ORDER BY id COLLATE "C" FOR UPDATE
  `);
  const user = users[0];
  if (
    !user ||
    !canCreateLocalCareRequest({
      id: actor.id,
      primaryRole: user.primaryRole,
      roles: roles.map((r) => r.role),
    })
  ) {
    throw new LocalCareRequestError(
      "FORBIDDEN",
      403,
      "Sign in with your participant account to save your own draft.",
    );
  }
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM provider_service_offerings WHERE id = ${input.source.offeringId} FOR UPDATE`,
  );
  await tx.$queryRaw(
    Prisma.sql`SELECT "offeringId" FROM local_catalogue_entries WHERE "offeringId" = ${input.source.offeringId} FOR UPDATE`,
  );
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM local_publication_grants WHERE id = ${grantId} FOR UPDATE`,
  );
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM local_coverages WHERE id = ${input.source.coverageId} FOR UPDATE`,
  );
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM local_feature_assertions WHERE "coverageId" = ${input.source.coverageId} ORDER BY id COLLATE "C" FOR UPDATE`,
  );
  await tx.$queryRaw(Prisma.sql`
    SELECT id FROM provider_capability_evidence WHERE id IN (
      SELECT "sourceEvidenceId" FROM local_feature_assertions WHERE "coverageId" = ${input.source.coverageId}
    ) ORDER BY id COLLATE "C" FOR UPDATE
  `);
}

export async function createLocalCareRequestV2(
  actor: LocalActor,
  rawInput: unknown,
): Promise<LocalCareRequestResult> {
  if (!getLocalConfig().requestsEnabled) {
    throw new LocalCareRequestError(
      "LOCAL_REQUESTS_DISABLED",
      503,
      "Saving Local drafts is unavailable.",
    );
  }
  if (!canCreateLocalCareRequest(actor)) {
    throw new LocalCareRequestError(
      "FORBIDDEN",
      403,
      "Sign in with your participant account to save your own draft.",
    );
  }
  const input = localCareRequestV2Schema.parse(rawInput);
  const { requestId, requestHash } = localCareV2CommandIdentity(
    actor.id,
    input,
  );
  try {
    return await prisma.$transaction(
      async (tx) => {
        const existing = await tx.careRequest.findUnique({
          where: { id: requestId },
          select: receiptSelect,
        });
        // An owned successful receipt remains replayable after token/source expiry.
        if (existing) return replay(existing, actor.id, requestHash);
        if (getLocalConfig().catalogueMode !== "persistent") stale();
        let reviewed;
        try {
          reviewed = verifyLocalReviewToken(input.source.reviewToken);
        } catch (error) {
          if (error instanceof LocalCatalogueTokenError) stale();
          throw error;
        }
        if (
          reviewed.offeringId !== input.source.offeringId ||
          reviewed.revisionId !== input.source.revisionId ||
          reviewed.coverageId !== input.source.coverageId ||
          reviewed.publicationVersion !== input.source.publicationVersion ||
          reviewed.publicContentHash !== input.source.publicContentHash
        )
          stale();
        await tx.$executeRaw(Prisma.sql`SET LOCAL lock_timeout = '5s'`);
        await lockLocalCareCatalogueScope(tx, actor, input, reviewed.grantId);
        // Recheck token time after lock waits too; never grant a stale review extra life.
        try {
          verifyLocalReviewToken(input.source.reviewToken);
        } catch (error) {
          if (error instanceof LocalCatalogueTokenError) stale();
          throw error;
        }
        const current = await getPersistentLocalOfferingForRequest(
          {
            offeringId: input.source.offeringId,
            coverageId: input.source.coverageId,
            reviewKeyId: reviewed.keyId,
            suburb: input.suburb,
            state: input.state,
            ...input.searchCriteria,
            deliveryMode: input.deliveryMode,
          },
          tx,
        );
        if (
          !current ||
          Object.entries(current.reviewFacts).some(
            ([key, value]) => reviewed[key as keyof typeof reviewed] !== value,
          )
        )
          stale();
        const offering = current.offering;
        const request = await createCareRequest(
          {
            participantId: actor.id,
            createdById: actor.id,
            requestType: input.requestType,
            title: input.title,
            description: input.description,
            suburb: input.suburb,
            state: input.state,
            shareAccessibility: false,
            linkedTransportRequired: false,
          },
          {
            tx,
            requestId,
            intakeMetadata: {
              source: "mapable_local",
              version: 2,
              requestHash,
              reviewedAt: new Date().toISOString(),
              eligibilityCheckedAt: current.eligibilityCheckedAt.toISOString(),
              searchCriteria: input.searchCriteria,
              deliveryMode: input.deliveryMode ?? null,
              publication: { ...current.reviewFacts },
              offering: {
                id: offering.offeringId,
                organisationId: offering.organisationId,
                organisationName: offering.organisationName,
                title: offering.title,
                serviceType: offering.serviceType,
                availability: "unknown",
                matchedCoverage: offering.matchedCoverage,
              },
            },
          },
        );
        return {
          request: { id: request.id, status: "draft" as const },
          created: true,
        };
      },
      { timeout: 15_000, maxWait: 5_000 },
    );
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      const existing = await prisma.careRequest.findUnique({
        where: { id: requestId },
        select: receiptSelect,
      });
      if (existing) return replay(existing, actor.id, requestHash);
    }
    throw error;
  }
}
