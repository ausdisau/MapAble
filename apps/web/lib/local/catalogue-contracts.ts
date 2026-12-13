import { z } from "zod";

import {
  localOfferingIdSchema,
  localSearchCriteriaSchema,
  localStateSchema,
  localSuburbSchema,
} from "@/lib/local/contracts";
import { careRequestTypeSchema } from "@/lib/validation/care";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const date = z.string().datetime();
const opaqueToken = z.string().min(16).max(4096);
const localFeatureKey = z.string().min(1).max(80);

export const localCursorPayloadV2Schema = z
  .object({
    kind: z.literal("local_catalogue_cursor"),
    version: z.literal(2),
    keyId: z.string().min(1).max(32),
    queryHash: hash,
    policyVersion: z.string().min(1).max(64),
    lastOfferingId: localOfferingIdSchema,
    issuedAt: date,
    expiresAt: date,
  })
  .strict();

export const localReviewTokenPayloadV2Schema = z
  .object({
    kind: z.literal("local_catalogue_review"),
    version: z.literal(2),
    keyId: z.string().min(1).max(32),
    offeringId: localOfferingIdSchema,
    revisionId: localOfferingIdSchema,
    publicContentHash: hash,
    coverageId: localOfferingIdSchema,
    publicationVersion: z.number().int().nonnegative(),
    grantId: localOfferingIdSchema,
    grantVersion: z.number().int().positive(),
    decisionId: localOfferingIdSchema,
    criteriaHash: hash,
    coverageEvidenceDigest: hash,
    policyVersion: z.string().min(1).max(64),
    issuedAt: date,
    expiresAt: date,
  })
  .strict();

// Signed with a server-owned, purpose-separated key and key ID. Signature,
// timestamp ordering, expiry and queryHash are validated BEFORE database use.
// This is a live catalogue cursor, not a snapshot or an authorisation token.
export const localSearchV2Schema = z
  .object({
    catalogueVersion: z.literal(2),
    suburb: localSuburbSchema,
    state: localStateSchema.optional(),
    ...localSearchCriteriaSchema.shape,
    deliveryMode: z
      .enum(["AT_PARTICIPANT", "AT_PROVIDER", "REMOTE", "UNSPECIFIED"])
      .optional(),
    cursor: opaqueToken.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const localPublicFeatureSchema = z
  .object({
    kind: z.enum(["ACCESS", "COMMUNICATION"]),
    key: localFeatureKey,
    label: z.string().min(1).max(120),
    value: z.enum(["SUPPORTED", "NOT_SUPPORTED", "UNKNOWN"]),
    basis: z.enum(["provider_declared", "evidence_reviewed"]),
    status: z.enum(["current", "unknown", "expired", "revoked", "disputed"]),
    assertedAt: date.nullable(),
    expiresAt: date.nullable(),
  })
  .strict();

export const localMatchedCoverageSchema = z
  .object({
    coverageId: localOfferingIdSchema,
    locality: z
      .object({
        suburb: z.string().min(1).max(100),
        state: localStateSchema.nullable(),
      })
      .strict(),
    scopeLabel: z.string().min(1).max(200),
    deliveryMode: z.enum([
      "AT_PARTICIPANT",
      "AT_PROVIDER",
      "REMOTE",
      "UNSPECIFIED",
    ]),
    assertedAt: date,
    expiresAt: date,
    // These features belong to THIS coverage, not a union across all sites.
    features: z.array(localPublicFeatureSchema).max(200),
  })
  .strict();

export const localOfferingV2Schema = z
  .object({
    offeringId: localOfferingIdSchema,
    organisationId: localOfferingIdSchema,
    organisationName: z.string().min(1).max(200),
    title: z.string().min(1).max(120),
    description: z.string().min(1).max(2000),
    serviceType: z.string().min(1).max(100),
    publication: z
      .object({
        revisionId: localOfferingIdSchema,
        version: z.number().int().nonnegative(),
        publicContentHash: hash,
        publishedUnder: z.literal("provider_permission_and_operator_approval"),
      })
      .strict(),
    matchedCoverage: localMatchedCoverageSchema,
    hasOtherMatchingCoverage: z.boolean(),
    checkedAt: date,
    // Token validates reviewed facts; cookie session still establishes the actor.
    reviewToken: opaqueToken,
    availability: z.literal("unknown"),
    action: z.literal("review_private_care_draft"),
  })
  .strict();

export const localSearchResponseV2Schema = z
  .object({
    catalogueVersion: z.literal(2),
    results: z.array(localOfferingV2Schema).max(50),
    nextCursor: opaqueToken.nullable(),
    hasMore: z.boolean(),
    requestsEnabled: z.boolean(),
    checkedAt: date,
  })
  .strict()
  .refine(
    (r) =>
      r.hasMore
        ? r.results.length > 0 && r.nextCursor !== null
        : r.nextCursor === null,
    { message: "Pagination must describe the returned eligible results." },
  );

export const localReviewedSourceV2Schema = z
  .object({
    offeringId: localOfferingIdSchema,
    revisionId: localOfferingIdSchema,
    coverageId: localOfferingIdSchema,
    publicationVersion: z.number().int().nonnegative(),
    publicContentHash: hash,
    reviewToken: opaqueToken,
  })
  .strict();

export const localCareRequestV2Schema = z
  .object({
    version: z.literal(2),
    source: localReviewedSourceV2Schema,
    suburb: localSuburbSchema,
    state: localStateSchema.optional(),
    searchCriteria: localSearchCriteriaSchema,
    deliveryMode: z
      .enum(["AT_PARTICIPANT", "AT_PROVIDER", "REMOTE", "UNSPECIFIED"])
      .optional(),
    requestType: careRequestTypeSchema,
    title: z.string().trim().min(3).max(200),
    description: z.string().trim().min(1).max(5000),
    idempotencyKey: z
      .string()
      .uuid()
      .transform((v) => v.toLowerCase()),
    reviewed: z.literal(true),
  })
  .strict();

// Provider/reviewer command bodies NEVER accept actor IDs, authority receipts,
// assignment fields, status overrides, public=true, or participant records.
export const submitLocalPublicationSchema = z
  .object({
    offeringId: localOfferingIdSchema,
    expectedSourceUpdatedAt: date,
    expectedEntryVersion: z.number().int().nonnegative(),
    expectedDraftVersion: z.number().int().positive(),
    reviewedPublicContentHash: hash,
    providerAuthorised: z.literal(true),
    termsVersion: z.string().min(1).max(64),
    validUntil: date,
    idempotencyKey: z.string().uuid(),
  })
  .strict();

const draftAssertion = z
  .object({
    kind: z.enum(["ACCESS", "COMMUNICATION"]),
    featureKey: z.string().max(80),
    label: z.string().max(120),
    value: z.enum(["SUPPORTED", "NOT_SUPPORTED", "UNKNOWN"]),
    basis: z.enum(["PROVIDER_DECLARED", "EVIDENCE_REVIEWED"]),
    assertedAt: date.nullable(),
    validFrom: date.nullable(),
    expiresAt: date.nullable(),
    sourceEvidenceId: localOfferingIdSchema.nullable(),
  })
  .strict();

export const localCatalogueDraftContentV2Schema = z
  .object({
    version: z.literal(2),
    title: z.string().trim().max(120),
    description: z.string().trim().max(2000),
    serviceTypeLabel: z.string().trim().max(100),
    coverages: z
      .array(
        z
          .object({
            coverageKey: z.string().min(1).max(128),
            suburb: z.string().max(100),
            state: localStateSchema.optional(),
            sourceLabel: z.string().max(200),
            scopeLabel: z.string().max(200),
            deliveryMode: z.enum([
              "AT_PARTICIPANT",
              "AT_PROVIDER",
              "REMOTE",
              "UNSPECIFIED",
            ]),
            assertedAt: date.nullable(),
            validFrom: date.nullable(),
            expiresAt: date.nullable(),
            assertions: z.array(draftAssertion).max(200),
          })
          .strict(),
      )
      .max(1000),
  })
  .strict();

export const saveLocalCatalogueDraftSchema = z
  .object({
    offeringId: localOfferingIdSchema,
    expectedDraftVersion: z.number().int().nonnegative(),
    sourceOfferingUpdatedAt: date,
    content: localCatalogueDraftContentV2Schema,
    idempotencyKey: z.string().uuid(),
  })
  .strict();

export const decideLocalPublicationSchema = z
  .object({
    revisionId: localOfferingIdSchema,
    grantId: localOfferingIdSchema,
    expectedEntryVersion: z.number().int().nonnegative(),
    reviewedPublicContentHash: hash,
    outcome: z.enum(["APPROVED", "CHANGES_REQUESTED", "REJECTED"]),
    reason: z.string().trim().min(1).max(2000),
    reviewedEvidenceAssertionIds: z
      .array(localOfferingIdSchema)
      .max(20000)
      .default([]),
    idempotencyKey: z.string().uuid(),
  })
  .strict();

export const withdrawLocalPublicationSchema = z
  .object({
    offeringId: localOfferingIdSchema,
    expectedEntryVersion: z.number().int().nonnegative(),
    reason: z.string().trim().min(1).max(2000),
    idempotencyKey: z.string().uuid(),
  })
  .strict();

export const LOCAL_CATALOGUE_POLICY_VERSION = "local-catalogue-2.0";
export const LOCAL_REVIEWED_SOURCE_STATUSES = ["verified"] as const;
export const LOCAL_NORMALISATION_VERSION = 1;

export type LocalCatalogueDraftContentV2 = z.output<
  typeof localCatalogueDraftContentV2Schema
>;
export type LocalSearchResponseV2 = z.output<
  typeof localSearchResponseV2Schema
>;
export type LocalSearchV2Input = z.input<typeof localSearchV2Schema>;
export type LocalReviewTokenPayloadV2 = z.output<
  typeof localReviewTokenPayloadV2Schema
>;
export type LocalCursorPayloadV2 = z.output<typeof localCursorPayloadV2Schema>;
export type LocalMatchedCoverage = z.output<typeof localMatchedCoverageSchema>;
export type LocalSearchV2 = z.output<typeof localSearchV2Schema>;
export type LocalOfferingV2 = z.output<typeof localOfferingV2Schema>;
export type LocalCareRequestV2 = z.output<typeof localCareRequestV2Schema>;

export type LocalCatalogueCapability =
  | "catalogue:edit:org"
  | "catalogue:submit:org"
  | "catalogue:grant-publication:org"
  | "catalogue:withdraw:org"
  | "catalogue:review"
  | "catalogue:suspend";

const SCALAR_SEARCH_PARAMETERS = [
  "catalogueVersion",
  "suburb",
  "state",
  "serviceType",
  "deliveryMode",
  "cursor",
  "limit",
] as const;
const ARRAY_SEARCH_PARAMETERS = [
  "accessFeatures",
  "communicationCapabilities",
] as const;

/** Unknown terms remain mandatory; only the participant may change requirements. */
export function parseLocalSearchV2Params(
  params: URLSearchParams,
): LocalSearchV2 {
  const allowed = new Set<string>([
    ...SCALAR_SEARCH_PARAMETERS,
    ...ARRAY_SEARCH_PARAMETERS,
  ]);
  if (
    [...params.keys()].some((key) => !allowed.has(key)) ||
    SCALAR_SEARCH_PARAMETERS.some((key) => params.getAll(key).length > 1)
  ) {
    throw new Error("INVALID_LOCAL_SEARCH");
  }
  const input: Record<string, unknown> = {};
  for (const key of SCALAR_SEARCH_PARAMETERS) {
    const value = params.get(key);
    if (value !== null)
      input[key] = key === "catalogueVersion" && value === "2" ? 2 : value;
  }
  for (const key of ARRAY_SEARCH_PARAMETERS) {
    input[key] = params.getAll(key).flatMap((value) => value.split(","));
  }
  return localSearchV2Schema.parse(input);
}
