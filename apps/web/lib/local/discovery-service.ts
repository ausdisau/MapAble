import type { Prisma } from "@prisma/client";

import { getLocalConfig } from "@/lib/config/local";
import {
  LOCAL_STATES,
  localOfferingRequestQuerySchema,
  localOfferingSchema,
  localSearchQuerySchema,
  localSearchResponseSchema,
  normaliseLocalValue,
  type LocalOffering,
  type LocalOfferingRequestQuery,
  type LocalSearchQuery,
  type LocalSearchQueryInput,
  type LocalSearchResponse,
} from "@/lib/local/contracts";
import { prisma } from "@/lib/prisma";

export class LocalDiscoveryDisabledError extends Error {
  constructor() {
    super("LOCAL_DISABLED");
    this.name = "LocalDiscoveryDisabledError";
  }
}

export type LocalDiscoveryDatabase = Pick<
  Prisma.TransactionClient,
  "providerServiceOffering"
>;

// No contacts, private documents, participant records or evidence relations.
const publicOfferingSelect = {
  id: true,
  organisationId: true,
  title: true,
  description: true,
  serviceType: true,
  serviceAreas: true,
  deliveryModes: true,
  accessibilityFeatures: true,
  communicationCapabilities: true,
  evidenceExpiresAt: true,
  updatedAt: true,
  organisation: { select: { name: true } },
} as const;

type LocalCatalogueRow = Prisma.ProviderServiceOfferingGetPayload<{
  select: typeof publicOfferingSelect;
}>;

/**
 * Accept exact provider-declared locality labels. A state filter needs an
 * explicit "Suburb, NSW" or "Suburb NSW" declaration; an office address or bare
 * suburb is not evidence of coverage in a particular state.
 */
export function offeringCoversLocality(
  serviceAreas: readonly string[],
  suburb: string,
  state?: string,
): boolean {
  const wantedSuburb = normaliseLocalValue(suburb);
  const wantedState = state?.trim().toUpperCase();
  return serviceAreas.some((area) => {
    const normalised = normaliseLocalValue(area);
    const stateSuffix = normalised.match(/^(.*?)(?:,\s*|\s+)([a-z]{2,3})$/);
    const declaredState = stateSuffix?.[2]?.toUpperCase();
    const hasState =
      declaredState !== undefined &&
      (LOCAL_STATES as readonly string[]).includes(declaredState);
    const declaredSuburb = hasState
      ? (stateSuffix?.[1]?.trim() ?? "")
      : normalised;
    return (
      declaredSuburb === wantedSuburb &&
      (!wantedState || (hasState && declaredState === wantedState))
    );
  });
}

function hasEveryFeature(
  declared: readonly string[],
  required: readonly string[],
) {
  const values = new Set(declared.map(normaliseLocalValue));
  return required.every((feature) => values.has(feature));
}

function matchesMandatoryFilters(
  row: LocalCatalogueRow,
  input: Pick<
    LocalSearchQuery,
    | "suburb"
    | "state"
    | "serviceType"
    | "accessFeatures"
    | "communicationCapabilities"
  >,
  now: Date,
) {
  const hasRequiredCapabilities =
    input.accessFeatures.length > 0 ||
    input.communicationCapabilities.length > 0;
  return (
    offeringCoversLocality(row.serviceAreas, input.suburb, input.state) &&
    (!input.serviceType ||
      normaliseLocalValue(row.serviceType) === input.serviceType) &&
    hasEveryFeature(row.accessibilityFeatures, input.accessFeatures) &&
    hasEveryFeature(
      row.communicationCapabilities,
      input.communicationCapabilities,
    ) &&
    // Expired declarations can be inspected, but cannot satisfy a current need.
    (!hasRequiredCapabilities ||
      !row.evidenceExpiresAt ||
      row.evidenceExpiresAt > now)
  );
}

function toPublicOffering(row: LocalCatalogueRow, now: Date): LocalOffering {
  const hasCapabilityDeclaration =
    row.accessibilityFeatures.length > 0 ||
    row.communicationCapabilities.length > 0;
  const evidenceStatus =
    row.evidenceExpiresAt && row.evidenceExpiresAt <= now
      ? "expired"
      : hasCapabilityDeclaration
        ? "declared"
        : "unknown";

  return localOfferingSchema.parse({
    offeringId: row.id,
    organisationId: row.organisationId,
    organisationName: row.organisation.name,
    title: row.title,
    description: row.description,
    serviceType: row.serviceType,
    serviceAreas: row.serviceAreas,
    deliveryModes: row.deliveryModes,
    accessFeatures: row.accessibilityFeatures,
    communicationCapabilities: row.communicationCapabilities,
    evidence: {
      status: evidenceStatus,
      expiresAt: row.evidenceExpiresAt?.toISOString() ?? null,
    },
    provenance: {
      source: "provider_service_catalogue",
      sourceId: row.id,
      publication: "approved_for_local",
    },
    freshness: { updatedAt: row.updatedAt.toISOString() },
    availability: "unknown",
    action: "review_private_care_draft",
  });
}

async function readApprovedOfferings(
  approvedIds: readonly string[],
  db: LocalDiscoveryDatabase,
) {
  if (approvedIds.length === 0) return [];
  // The publication allowlist is bounded. Do not add take here: mandatory
  // locality and capability filters must run across the full approved set.
  return db.providerServiceOffering.findMany({
    where: {
      id: { in: [...approvedIds] },
      status: "active",
      deletedAt: null,
      organisation: {
        status: "active",
        organisationType: "care_provider",
        verificationStatus: "verified",
      },
    },
    select: publicOfferingSelect,
    orderBy: { id: "asc" },
  });
}

export async function searchLocalOfferings(
  input: LocalSearchQueryInput,
  db: LocalDiscoveryDatabase = prisma,
): Promise<LocalSearchResponse> {
  const config = getLocalConfig();
  if (!config.enabled || config.catalogueMode !== "pilot_allowlist")
    throw new LocalDiscoveryDisabledError();
  const query = localSearchQuerySchema.parse(input);
  const rows = await readApprovedOfferings(config.publicOfferingIds, db);
  const now = new Date();
  const matching = rows
    .filter((row) => matchesMandatoryFilters(row, query, now))
    .filter((row) => !query.cursor || row.id > query.cursor)
    .sort((left, right) =>
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
    );
  const hasMore = matching.length > query.limit;
  const page = matching.slice(0, query.limit);
  return localSearchResponseSchema.parse({
    results: page.map((row) => toPublicOffering(row, now)),
    nextCursor: hasMore ? page[page.length - 1]!.id : null,
    hasMore,
    requestsEnabled: config.requestsEnabled,
  });
}

/** Revalidate the approved source during a private draft transaction. */
export async function getLocalOfferingForRequest(
  input: LocalOfferingRequestQuery,
  db: LocalDiscoveryDatabase = prisma,
): Promise<LocalOffering | null> {
  const config = getLocalConfig();
  if (!config.enabled || config.catalogueMode !== "pilot_allowlist")
    return null;
  const query = localOfferingRequestQuerySchema.parse(input);
  if (!config.publicOfferingIds.includes(query.offeringId)) return null;
  const rows = await readApprovedOfferings([query.offeringId], db);
  const now = new Date();
  const row = rows.find(
    (offering) =>
      offering.id === query.offeringId &&
      matchesMandatoryFilters(
        offering,
        {
          suburb: query.suburb,
          state: query.state,
          ...query.searchCriteria,
        },
        now,
      ),
  );
  return row ? toPublicOffering(row, now) : null;
}
