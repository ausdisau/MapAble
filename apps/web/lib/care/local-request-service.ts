import { createHash } from "node:crypto";

import type { Prisma } from "@prisma/client";

import type { CurrentUser } from "@/lib/auth/current-user";
import { hasPermission } from "@/lib/auth/permissions";
import { createCareRequest } from "@/lib/care/care-request-service";
import {
  localCareRequestSchema,
  type LocalCareRequestInput,
  type LocalCareRequestResult,
} from "@/lib/care/local-request-contract";
import { getLocalConfig } from "@/lib/config/local";
import { getLocalOfferingForRequest } from "@/lib/local/discovery-service";
import { prisma } from "@/lib/prisma";

type LocalActor = Pick<CurrentUser, "id" | "primaryRole" | "roles">;

export class LocalCareRequestError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
    public readonly existingRequestId?: string,
  ) {
    super(message);
    this.name = "LocalCareRequestError";
  }
}

/** Initial slice is participant self-service. Delegated decisions remain gated. */
export function canCreateLocalCareRequest(actor: LocalActor): boolean {
  const roles = new Set([actor.primaryRole, ...actor.roles]);
  return (
    roles.has("participant") &&
    [...roles].some((role) => hasPermission(role, "care:manage:self"))
  );
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function commandIdentity(actorId: string, input: LocalCareRequestInput) {
  return {
    // CareRequest.id already has a database uniqueness constraint. The identity is
    // scoped to the authenticated participant; it cannot overwrite another draft.
    requestId: `local_${digest([actorId, input.idempotencyKey])}`,
    requestHash: digest({
      offeringId: input.offeringId,
      offeringUpdatedAt: input.offeringUpdatedAt,
      suburb: input.suburb,
      state: input.state ?? null,
      searchCriteria: input.searchCriteria,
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
  careBooking: { select: { id: true } },
} satisfies Prisma.CareRequestSelect;

type StoredReceipt = Prisma.CareRequestGetPayload<{
  select: typeof receiptSelect;
}>;

function replay(
  existing: StoredReceipt,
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
    metadata.version !== 1 ||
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
    existing.careBooking !== null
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

/**
 * Local hands off into the canonical Care owner. This command saves a private,
 * unassigned draft; it does not submit, notify a supplier, reserve, or bill.
 */
export async function createLocalCareRequest(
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
  if (
    rawInput &&
    typeof rawInput === "object" &&
    "version" in rawInput &&
    rawInput.version === 2
  ) {
    const { createLocalCareRequestV2 } =
      await import("@/lib/care/local-request-v2-service");
    return createLocalCareRequestV2(actor, rawInput);
  }
  const input = localCareRequestSchema.parse(rawInput);
  const { requestId, requestHash } = commandIdentity(actor.id, input);

  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.careRequest.findUnique({
        where: { id: requestId },
        select: receiptSelect,
      });
      if (existing) return replay(existing, actor.id, requestHash);

      if (getLocalConfig().catalogueMode === "persistent") {
        throw new LocalCareRequestError(
          "REVIEW_REFRESH_REQUIRED",
          409,
          "Review the current catalogue details before saving a new draft.",
        );
      }

      const offering = await getLocalOfferingForRequest(
        {
          offeringId: input.offeringId,
          suburb: input.suburb,
          state: input.state,
          searchCriteria: input.searchCriteria,
        },
        tx,
      );
      if (!offering) {
        throw new LocalCareRequestError(
          "OFFERING_UNAVAILABLE",
          409,
          "This service is no longer listed for your area. Search again before saving.",
        );
      }
      if (offering.freshness.updatedAt !== input.offeringUpdatedAt) {
        throw new LocalCareRequestError(
          "OFFERING_CHANGED",
          409,
          "The service details have changed. Search again and review the updated service.",
        );
      }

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
            version: 1,
            requestHash,
            reviewedAt: new Date().toISOString(),
            searchCriteria: input.searchCriteria,
            offering: {
              id: offering.offeringId,
              organisationId: offering.organisationId,
              organisationName: offering.organisationName,
              title: offering.title,
              serviceType: offering.serviceType,
              updatedAt: offering.freshness.updatedAt,
              evidenceStatus: offering.evidence.status,
              availability: offering.availability,
            },
          },
        },
      );
      return {
        request: { id: request.id, status: "draft" as const },
        created: true,
      };
    });
  } catch (error) {
    // A competing identical request may win the unique-key race. Read only after
    // the failed transaction has rolled back, and check the stored payload hash.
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
