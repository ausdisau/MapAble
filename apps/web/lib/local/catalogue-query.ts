import { Prisma } from "@prisma/client";
import { z } from "zod";

import { getLocalConfig } from "@/lib/config/local";
import {
  LOCAL_CATALOGUE_POLICY_VERSION,
  LOCAL_REVIEWED_SOURCE_STATUSES,
  localOfferingV2Schema,
  localSearchResponseV2Schema,
  localSearchV2Schema,
  type LocalOfferingV2,
  type LocalSearchResponseV2,
  type LocalSearchV2,
  type LocalSearchV2Input,
} from "@/lib/local/catalogue-contracts";
import {
  buildLocalCoverageEvidenceDigest,
  buildLocalCriteriaHash,
  createLocalCursor,
  createLocalReviewToken,
  getLocalCatalogueActiveKeyId,
  verifyLocalCursor,
  type LocalReviewFacts,
  type LocalSemanticCriteria,
} from "@/lib/local/catalogue-tokens";
import { prisma } from "@/lib/prisma";

export type LocalCatalogueQueryDatabase = Pick<
  Prisma.TransactionClient,
  "$queryRaw"
>;

type QueryOptions = {
  afterOfferingId?: string;
  selectedCoverageId?: string;
  selectedOfferingId?: string;
};

// The eligibility probe and public feature projection share these exact policy
// fragments, so expiry, source version and scope checks cannot drift between them.
const SOURCE_POLICY = Prisma.sql`    CROSS JOIN LATERAL (
      SELECT COALESCE(
        (
          -- A finite, reviewed-for-publication provider declaration is labelled
          -- as such. It does not acquire independent verification by this test.
          (assertion.basis = 'PROVIDER_DECLARED'
            AND assertion."sourceEvidenceId" IS NULL)
          OR
          (assertion.basis = 'EVIDENCE_REVIEWED'
            AND source_evidence.id IS NOT NULL
            AND assertion."expectedEvidenceVersion" IS NOT NULL
            AND assertion."expectedEvidenceVersion" > 0
            AND source_evidence."localEvidenceVersion"
                  = assertion."expectedEvidenceVersion"
            AND source_evidence."organisationId" = coverage."organisationId"
            AND source_evidence."verificationStatus"
                  = ANY(params.allowed_source_statuses)
            AND lower(btrim(source_evidence."verificationStatus"))
                  NOT IN ('rejected', 'suspended', 'revoked', 'disputed')
            AND source_evidence."permittedPurposes"
                  @> ARRAY['mapable_local_public_catalogue']::text[]
            AND assertion."evidenceScopeReviewedAt" IS NOT NULL
            AND assertion."evidenceScopeReviewedAt" <= params.checked_at
            AND assertion."evidenceScopeReviewerId" IS NOT NULL
            AND jsonb_typeof(assertion."evidenceScopeReceipt") = 'object'
            AND assertion."evidenceScopeReceipt" -> 'version' = '1'::jsonb
            AND assertion."evidenceScopeReceipt" -> 'scopeApproved' = 'true'::jsonb
            AND assertion."evidenceScopeReceipt" ->> 'policyVersion'
                  = params.policy_version
            AND assertion."evidenceScopeReceipt" ->> 'organisationId'
                  = coverage."organisationId"
            AND assertion."evidenceScopeReceipt" ->> 'offeringId'
                  = revision."offeringId"
            AND assertion."evidenceScopeReceipt" ->> 'revisionId' = revision.id
            AND assertion."evidenceScopeReceipt" ->> 'coverageId' = coverage.id
            AND assertion."evidenceScopeReceipt" ->> 'serviceTypeKey'
                  = revision."serviceTypeKey"
            AND assertion."evidenceScopeReceipt" ->> 'sourceServiceTypeKey'
                  = revision."serviceTypeKey"
            AND assertion."evidenceScopeReceipt" ->> 'featureKind'
                  = assertion.kind::text
            AND assertion."evidenceScopeReceipt" ->> 'featureKey'
                  = assertion."featureKey"
            AND assertion."evidenceScopeReceipt" ->> 'sourceEvidenceId'
                  = source_evidence.id
            AND assertion."evidenceScopeReceipt" -> 'sourceEvidenceVersion'
                  = to_jsonb(source_evidence."localEvidenceVersion")
            AND assertion."evidenceScopeReceipt" ->> 'sourceServiceType'
                  = source_evidence."serviceType"
            AND assertion."evidenceScopeReceipt" ->> 'sourceVerificationStatus'
                  = source_evidence."verificationStatus"
            AND assertion."evidenceScopeReceipt" -> 'sourceGeography'
                  = COALESCE(to_jsonb(source_evidence.geography), 'null'::jsonb)
            AND assertion."evidenceScopeReceipt" ->> 'permittedPurpose'
                  = 'mapable_local_public_catalogue'
            AND assertion."evidenceScopeReceipt" ->> 'reviewedById'
                  = assertion."evidenceScopeReviewerId")
        ), FALSE
      ) AS binding_is_valid
    ) AS source_policy`;
const ASSERTION_POLICY = Prisma.sql`    CROSS JOIN LATERAL (
      SELECT COALESCE(
        source_policy.binding_is_valid
        AND assertion."assertedAt" IS NOT NULL
        AND assertion."assertedAt" <= params.checked_at
        AND assertion."validFrom" IS NOT NULL
        AND assertion."validFrom" <= params.checked_at
        AND assertion."expiresAt" IS NOT NULL
        AND assertion."expiresAt" > params.checked_at
        AND assertion."expiresAt" > assertion."validFrom"
        AND assertion."revokedAt" IS NULL
        AND assertion."disputedAt" IS NULL
        AND (
          assertion.basis = 'PROVIDER_DECLARED'
          OR (
            source_evidence."effectiveAt" AT TIME ZONE 'UTC'
                  <= params.checked_at
            AND isfinite(source_evidence."effectiveAt")
            AND source_evidence."expiresAt" IS NOT NULL
            AND isfinite(source_evidence."expiresAt")
            AND source_evidence."expiresAt" AT TIME ZONE 'UTC'
                  > params.checked_at
            AND source_evidence."revokedAt" IS NULL
            AND source_evidence."disputedAt" IS NULL
          )
        ), FALSE
      ) AS is_current_fact
    ) AS assertion_policy`;

/** One bounded result read. Every required feature is checked within one coverage
 * before either LIMIT. All user values are Prisma parameters, never SQL text. */
export function buildLocalCatalogueQuery(
  query: LocalSearchV2,
  options: QueryOptions = {},
): Prisma.Sql {
  const requiredPairs = [
    ...query.accessFeatures.map((featureKey) => ({
      kind: "ACCESS",
      featureKey,
    })),
    ...query.communicationCapabilities.map((featureKey) => ({
      kind: "COMMUNICATION",
      featureKey,
    })),
  ];
  return Prisma.sql`WITH params AS (
  SELECT
    ${query.suburb}::text AS suburb_key,
    ${query.state ?? null}::text AS state_code,
    ${query.serviceType ?? null}::text AS service_type_key,
    ${JSON.stringify(requiredPairs)}::jsonb AS required_pairs,
    ${options.afterOfferingId ?? null}::text AS after_offering_id,
    ${query.limit}::integer AS page_size,
    ${LOCAL_CATALOGUE_POLICY_VERSION}::text AS policy_version,
    ${[...LOCAL_REVIEWED_SOURCE_STATUSES]}::text[] AS allowed_source_statuses,
    ${options.selectedCoverageId ?? null}::text AS selected_coverage_id,
    ${options.selectedOfferingId ?? null}::text AS selected_offering_id,
    ${query.deliveryMode ?? null}::"LocalDeliveryMode" AS delivery_mode,
    statement_timestamp() AS checked_at
), matching_revision_ids AS MATERIALIZED (
  -- Seed from the locality index, not a global ordered catalogue prefetch.
  -- DISTINCT deduplicates sites within a revision. There is deliberately NO
  -- candidate LIMIT: all mandatory features are still checked downstream.
  -- MATERIALIZED is an initial plan choice to benchmark after approval; the
  -- correctness contract does not depend on one universal physical plan.
  SELECT DISTINCT coverage."revisionId"
  FROM params
  JOIN local_coverages AS coverage
    ON coverage."suburbKey" = params.suburb_key
  WHERE (params.state_code IS NULL OR coverage."stateCode" = params.state_code)
    AND (params.delivery_mode IS NULL OR coverage."deliveryMode" = params.delivery_mode)
    AND coverage."assertedAt" <= params.checked_at
    AND coverage."validFrom" <= params.checked_at
    AND coverage."expiresAt" > params.checked_at
    AND coverage."revokedAt" IS NULL
    AND coverage."disputedAt" IS NULL
    AND (params.selected_coverage_id IS NULL
         OR coverage.id = params.selected_coverage_id)
    AND (params.selected_offering_id IS NULL
         OR coverage."offeringId" = params.selected_offering_id)
), eligible_page AS MATERIALIZED (
SELECT
  entry."offeringId",
  entry."organisationId",
  entry.version AS "entryVersion",
  decision.id AS "_internalDecisionId",
  grant_row.id AS "_internalGrantId",
  grant_row.version AS "_internalGrantVersion",
  revision.id AS "publicationRevisionId",
  revision."revisionNumber",
  revision."publicContentHash",
  revision."projectionVersion",
  revision."normalisationVersion",
  revision."organisationName",
  revision.title,
  revision.description,
  revision."serviceTypeLabel",
  revision."serviceTypeKey",
  revision."sourceOfferingUpdatedAt" AT TIME ZONE 'UTC' AS "sourceUpdatedAt",
  decision."decidedAt" AS "publicationApprovedAt",
  LEAST(grant_row."validUntil", decision."validUntil") AS "publicationValidUntil",
  matched."coverageId",
  matched."coverageVersion",
  matched."coverageKey",
  matched."sourceLabel" AS "declaredLocalityLabel",
  matched."scopeLabel",
  matched."suburbKey",
  NULLIF(matched."stateCode", '') AS "declaredState",
  matched."deliveryMode",
  matched."assertedAt" AS "coverageAssertedAt",
  matched."expiresAt" AS "coverageExpiresAt",
  matched."hasOtherMatchingCoverage",
  params.checked_at AS "checkedAt",
  'provider_service_catalogue'::text AS "provenanceSource",
  'approved_for_local'::text AS "publicationStatus",
  'unknown'::text AS availability,
  'review_private_care_draft'::text AS action
FROM params
JOIN local_catalogue_entries AS entry ON TRUE
JOIN provider_service_offerings AS offering
  ON offering.id = entry."offeringId"
 AND offering."organisationId" = entry."organisationId"
-- Organisation has no @@map in the inspected schema: this quoted name matters.
JOIN "Organisation" AS organisation
  ON organisation.id = entry."organisationId"
JOIN local_publication_decisions AS decision
  ON decision.id = entry."currentDecisionId"
 AND decision."offeringId" = entry."offeringId"
 AND decision."organisationId" = entry."organisationId"
JOIN local_publication_grants AS grant_row
  ON grant_row.id = decision."grantId"
 AND grant_row."revisionId" = decision."revisionId"
 AND grant_row."offeringId" = decision."offeringId"
 AND grant_row."organisationId" = decision."organisationId"
JOIN local_offering_revisions AS revision
  ON revision.id = grant_row."revisionId"
 AND revision."offeringId" = grant_row."offeringId"
 AND revision."organisationId" = grant_row."organisationId"
JOIN matching_revision_ids AS locality_candidates
  ON locality_candidates."revisionId" = revision.id

JOIN LATERAL (
  SELECT
    coverage.id AS "coverageId",
    coverage.version AS "coverageVersion",
    coverage."coverageKey",
    coverage."sourceLabel",
    coverage."scopeLabel",
    coverage."suburbKey",
    coverage."stateCode",
    coverage."deliveryMode",
    coverage."assertedAt",
    coverage."expiresAt",
    -- Window count sees only rows satisfying ALL WHERE predicates below, but
    -- runs before the coverage LIMIT. Features still cannot combine sites.
    (count(*) OVER () > 1) AS "hasOtherMatchingCoverage"
  FROM local_coverages AS coverage



  WHERE coverage."revisionId" = revision.id
    AND coverage."offeringId" = revision."offeringId"
    AND coverage."organisationId" = revision."organisationId"
    AND coverage."suburbKey" = params.suburb_key
    AND (params.state_code IS NULL OR coverage."stateCode" = params.state_code)
    AND (params.delivery_mode IS NULL OR coverage."deliveryMode" = params.delivery_mode)
    AND coverage."assertedAt" <= params.checked_at
    AND coverage."validFrom" <= params.checked_at
    AND coverage."expiresAt" > params.checked_at
    AND coverage."expiresAt" > coverage."validFrom"
    AND coverage."revokedAt" IS NULL
    AND coverage."disputedAt" IS NULL
    AND (params.selected_coverage_id IS NULL
         OR coverage.id = params.selected_coverage_id)
    -- Each required pair must have a current positive assertion in this SAME
    -- coverage. Probe the unique scoped key; do not construct public JSON here.
    -- No candidate limit is introduced before these mandatory predicates.
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(params.required_pairs) AS required(kind text, "featureKey" text)
      WHERE NOT EXISTS (
        SELECT 1
        FROM local_feature_assertions AS assertion
        LEFT JOIN provider_capability_evidence AS source_evidence
          ON source_evidence.id = assertion."sourceEvidenceId"
         AND source_evidence."organisationId" = assertion."organisationId"
        ${SOURCE_POLICY}
        ${ASSERTION_POLICY}
        WHERE assertion."coverageId" = coverage.id
          AND assertion."organisationId" = coverage."organisationId"
          AND assertion.kind = required.kind::"LocalFeatureKind"
          AND assertion."featureKey" = required."featureKey"
          AND assertion.value = 'SUPPORTED'
          AND assertion_policy.is_current_fact
      )
    )
  ORDER BY coverage.id COLLATE "C"
  LIMIT 1
) AS matched ON TRUE

WHERE entry.status = 'PUBLISHED'
  AND entry."withdrawnAt" IS NULL
  AND offering.status = 'active'
  AND offering."deletedAt" IS NULL
  AND organisation.status = 'active'
  AND organisation."organisationType" = 'care_provider'
  AND organisation."verificationStatus" = 'verified'
  AND decision.outcome = 'APPROVED'
  AND decision."decidedAt" <= params.checked_at
  AND decision."validUntil" IS NOT NULL
  AND decision."validUntil" > params.checked_at
  AND decision."policyVersion" = params.policy_version
  AND jsonb_typeof(decision."authorityReceipt") = 'object'
  AND decision."authorityReceipt" <> '{}'::jsonb
  AND grant_row.channel = 'mapable_local'
  AND grant_row.purpose = 'public_catalogue'
  AND grant_row."fieldSetVersion" = 2
  AND grant_row."authorisedAt" <= params.checked_at
  AND grant_row."validFrom" <= params.checked_at
  AND grant_row."validUntil" > params.checked_at
  AND grant_row."validUntil" > grant_row."validFrom"
  AND grant_row."revokedAt" IS NULL
  AND jsonb_typeof(grant_row."authorityReceipt") = 'object'
  AND grant_row."authorityReceipt" <> '{}'::jsonb
  AND revision."submittedAt" <= params.checked_at
  AND revision."projectionVersion" = 2
  AND revision."normalisationVersion" = 1
  AND revision."publicContentHash" = grant_row."publicContentHash"
  AND revision."publicContentHash" = decision."publicContentHash"
  AND (params.service_type_key IS NULL
       OR revision."serviceTypeKey" = params.service_type_key)
  AND (params.after_offering_id IS NULL
       OR entry."offeringId" COLLATE "C" > params.after_offering_id COLLATE "C")
  AND (params.selected_offering_id IS NULL
       OR entry."offeringId" = params.selected_offering_id)
  AND jsonb_typeof(params.required_pairs) = 'array'
  -- Fail closed for a server adapter accidentally passing an invalid page size.
  AND params.page_size BETWEEN 1 AND 50
ORDER BY entry."offeringId" COLLATE "C"
LIMIT (SELECT LEAST(GREATEST(page_size, 1), 50) + 1 FROM params)
)
 , projected_page AS (
  SELECT eligible_page.*, scoped_features."featureClaims"
  FROM eligible_page
  JOIN local_offering_revisions AS revision ON revision.id = eligible_page."publicationRevisionId"
  JOIN local_coverages AS coverage ON coverage.id = eligible_page."coverageId"
  JOIN local_publication_grants AS grant_row ON grant_row.id = eligible_page."_internalGrantId"
  JOIN local_publication_decisions AS decision ON decision.id = eligible_page."_internalDecisionId"
  CROSS JOIN params
  CROSS JOIN LATERAL (
    SELECT
      COALESCE(
        jsonb_agg(jsonb_build_object(
          'assertionId', assertion.id,
          'assertionVersion', assertion.version,
          'expectedEvidenceVersion', assertion."expectedEvidenceVersion",
          'sourceEvidenceVersion', source_evidence."localEvidenceVersion",
          'kind', assertion.kind::text,
          'featureKey', assertion."featureKey",
          'label', assertion.label,
          'declaredValue', assertion.value::text,
          'basis', assertion.basis::text,
          'status', assertion_state.feature_status,
          'assertedAt', assertion."assertedAt",
          'declaredExpiresAt', assertion."expiresAt",
          'effectiveExpiresAt', CASE
            WHEN assertion."expiresAt" IS NULL THEN NULL
            WHEN assertion.basis = 'PROVIDER_DECLARED'
              THEN LEAST(assertion."expiresAt", coverage."expiresAt",
                         grant_row."validUntil", decision."validUntil")
            WHEN source_evidence."expiresAt" IS NOT NULL
              THEN LEAST(assertion."expiresAt",
                         source_evidence."expiresAt" AT TIME ZONE 'UTC',
                         coverage."expiresAt", grant_row."validUntil",
                         decision."validUntil")
            ELSE NULL
          END,
          'satisfiesRequiredFilter', assertion_state.satisfies_requirement
        ) ORDER BY assertion.kind, assertion."featureKey" COLLATE "C"),
        '[]'::jsonb
      ) AS "featureClaims"
    FROM local_feature_assertions AS assertion
    LEFT JOIN provider_capability_evidence AS source_evidence
      ON source_evidence.id = assertion."sourceEvidenceId"
     AND source_evidence."organisationId" = assertion."organisationId"

    ${SOURCE_POLICY}

    ${ASSERTION_POLICY}

    CROSS JOIN LATERAL (
      SELECT
        (assertion.value = 'SUPPORTED' AND assertion_policy.is_current_fact)
          AS satisfies_requirement,
        CASE
          WHEN assertion."revokedAt" IS NOT NULL
            OR (assertion.basis = 'EVIDENCE_REVIEWED' AND (
              source_evidence."revokedAt" IS NOT NULL
              OR lower(btrim(source_evidence."verificationStatus")) = 'revoked'
            )) THEN 'revoked'
          WHEN assertion."disputedAt" IS NOT NULL
            OR (assertion.basis = 'EVIDENCE_REVIEWED' AND (
              source_evidence."disputedAt" IS NOT NULL
              OR lower(btrim(source_evidence."verificationStatus")) = 'disputed'
            )) THEN 'disputed'
          -- An unreviewed source version/scope cannot retain a current badge.
          WHEN NOT source_policy.binding_is_valid THEN 'unknown'
          WHEN assertion."expiresAt" <= params.checked_at
            OR (assertion.basis = 'EVIDENCE_REVIEWED'
              AND source_evidence."expiresAt" AT TIME ZONE 'UTC'
                    <= params.checked_at) THEN 'expired'
          WHEN assertion.value = 'UNKNOWN'
            OR NOT assertion_policy.is_current_fact THEN 'unknown'
          ELSE 'current'
        END AS feature_status
    ) AS assertion_state
    WHERE assertion."coverageId" = coverage.id
      AND assertion."organisationId" = coverage."organisationId"
  ) AS scoped_features
)
SELECT params.checked_at AS "checkedAt",
       COALESCE((SELECT jsonb_agg(to_jsonb(projected_page) ORDER BY "offeringId" COLLATE "C")
                 FROM projected_page), '[]'::jsonb) AS results
FROM params`;
}

const sqlDate = z
  .union([z.date(), z.string().datetime({ offset: true })])
  .transform((value) => (typeof value === "string" ? new Date(value) : value));
const featureClaimSchema = z.object({
  assertionId: z.string(),
  assertionVersion: z.number().int(),
  expectedEvidenceVersion: z.number().int().nullable(),
  sourceEvidenceVersion: z.number().int().nullable(),
  kind: z.enum(["ACCESS", "COMMUNICATION"]),
  featureKey: z.string(),
  label: z.string(),
  declaredValue: z.enum(["SUPPORTED", "NOT_SUPPORTED", "UNKNOWN"]),
  basis: z.enum(["PROVIDER_DECLARED", "EVIDENCE_REVIEWED"]),
  status: z.enum(["current", "unknown", "expired", "revoked", "disputed"]),
  assertedAt: sqlDate.nullable(),
  declaredExpiresAt: sqlDate.nullable(),
  effectiveExpiresAt: sqlDate.nullable(),
  satisfiesRequiredFilter: z.boolean(),
});
const rowSchema = z.object({
  offeringId: z.string(),
  organisationId: z.string(),
  entryVersion: z.number().int().nonnegative(),
  _internalDecisionId: z.string(),
  _internalGrantId: z.string(),
  _internalGrantVersion: z.number().int().positive(),
  publicationRevisionId: z.string(),
  publicContentHash: z.string(),
  organisationName: z.string(),
  title: z.string(),
  description: z.string(),
  serviceTypeLabel: z.string(),
  serviceTypeKey: z.string(),
  coverageId: z.string(),
  coverageVersion: z.number().int().positive(),
  coverageKey: z.string(),
  scopeLabel: z.string(),
  suburbKey: z.string(),
  declaredState: z.string().nullable(),
  deliveryMode: z.enum([
    "AT_PARTICIPANT",
    "AT_PROVIDER",
    "REMOTE",
    "UNSPECIFIED",
  ]),
  coverageAssertedAt: sqlDate,
  coverageExpiresAt: sqlDate,
  hasOtherMatchingCoverage: z.boolean(),
  featureClaims: z.array(featureClaimSchema).max(200),
  checkedAt: sqlDate,
});
const queryResultSchema = z
  .array(
    z.object({
      checkedAt: sqlDate,
      results: z.array(rowSchema).max(51),
    }),
  )
  .length(1);
export type LocalCatalogueRow = z.output<typeof rowSchema>;

async function readEligible(
  query: LocalSearchV2,
  options: QueryOptions,
  db: LocalCatalogueQueryDatabase,
) {
  const rows = await db.$queryRaw<unknown>(
    buildLocalCatalogueQuery(query, options),
  );
  return queryResultSchema.parse(rows)[0]!;
}

function reviewFacts(
  row: LocalCatalogueRow,
  query: LocalSemanticCriteria,
  keyId: string,
): LocalReviewFacts {
  return {
    offeringId: row.offeringId,
    revisionId: row.publicationRevisionId,
    publicContentHash: row.publicContentHash,
    coverageId: row.coverageId,
    publicationVersion: row.entryVersion,
    grantId: row._internalGrantId,
    grantVersion: row._internalGrantVersion,
    decisionId: row._internalDecisionId,
    criteriaHash: buildLocalCriteriaHash(query, row.coverageId, keyId),
    coverageEvidenceDigest: buildLocalCoverageEvidenceDigest(
      {
        revisionId: row.publicationRevisionId,
        coverageId: row.coverageId,
        coverageVersion: row.coverageVersion,
        deliveryMode: row.deliveryMode,
        assertedAt: row.coverageAssertedAt.toISOString(),
        expiresAt: row.coverageExpiresAt.toISOString(),
        features: row.featureClaims.map((claim) => ({
          ...claim,
          assertedAt: claim.assertedAt?.toISOString() ?? null,
          declaredExpiresAt: claim.declaredExpiresAt?.toISOString() ?? null,
          effectiveExpiresAt: claim.effectiveExpiresAt?.toISOString() ?? null,
        })),
      },
      keyId,
    ),
    policyVersion: LOCAL_CATALOGUE_POLICY_VERSION,
  };
}

function publicOffering(
  row: LocalCatalogueRow,
  query: LocalSemanticCriteria,
): LocalOfferingV2 {
  const keyId = getLocalCatalogueActiveKeyId();
  // Explicit field projection: no authority receipts, evidence source identifiers,
  // provider contacts or participant records are spread into this DTO.
  return localOfferingV2Schema.parse({
    offeringId: row.offeringId,
    organisationId: row.organisationId,
    organisationName: row.organisationName,
    title: row.title,
    description: row.description,
    serviceType: row.serviceTypeLabel,
    publication: {
      revisionId: row.publicationRevisionId,
      version: row.entryVersion,
      publicContentHash: row.publicContentHash,
      publishedUnder: "provider_permission_and_operator_approval",
    },
    matchedCoverage: {
      coverageId: row.coverageId,
      locality: { suburb: row.suburbKey, state: row.declaredState },
      scopeLabel: row.scopeLabel,
      deliveryMode: row.deliveryMode,
      assertedAt: row.coverageAssertedAt.toISOString(),
      expiresAt: row.coverageExpiresAt.toISOString(),
      features: row.featureClaims.map((claim) => ({
        kind: claim.kind,
        key: claim.featureKey,
        label: claim.label,
        value: claim.declaredValue,
        basis:
          claim.basis === "PROVIDER_DECLARED"
            ? "provider_declared"
            : "evidence_reviewed",
        status: claim.status,
        assertedAt: claim.assertedAt?.toISOString() ?? null,
        expiresAt: claim.effectiveExpiresAt?.toISOString() ?? null,
      })),
    },
    hasOtherMatchingCoverage: row.hasOtherMatchingCoverage,
    checkedAt: row.checkedAt.toISOString(),
    reviewToken: createLocalReviewToken(reviewFacts(row, query, keyId)),
    availability: "unknown",
    action: "review_private_care_draft",
  });
}

export async function searchPersistentLocalOfferings(
  input: LocalSearchV2Input,
  db: LocalCatalogueQueryDatabase = prisma,
): Promise<LocalSearchResponseV2> {
  const config = getLocalConfig();
  if (!config.enabled || config.catalogueMode !== "persistent")
    throw new Error("LOCAL_DISABLED");
  const query = localSearchV2Schema.parse(input);
  // Validate key configuration even for empty results: partial enablement must fail closed.
  getLocalCatalogueActiveKeyId();
  const cursor = query.cursor
    ? verifyLocalCursor(query.cursor, query)
    : undefined;
  const result = await readEligible(
    query,
    { afterOfferingId: cursor?.lastOfferingId },
    db,
  );
  const hasMore = result.results.length > query.limit;
  const page = result.results.slice(0, query.limit);
  return localSearchResponseV2Schema.parse({
    catalogueVersion: 2,
    results: page.map((row) => publicOffering(row, query)),
    nextCursor: hasMore
      ? createLocalCursor(query, page[page.length - 1]!.offeringId)
      : null,
    hasMore,
    requestsEnabled: config.requestsEnabled,
    checkedAt: result.checkedAt.toISOString(),
  });
}

export type LocalPersistentRequestQuery = LocalSemanticCriteria & {
  offeringId: string;
  coverageId: string;
  /** Use the verified review token's key ID so a retained rotation key is valid. */
  reviewKeyId?: string;
};

export type LocalPersistentRequestMatch = {
  offering: LocalOfferingV2;
  reviewFacts: LocalReviewFacts;
  eligibilityCheckedAt: Date;
};

/** Care must acquire the prescribed locks first; this statement obtains fresh
 * database time after the waits, and rechecks the exact selected coverage. */
export async function getPersistentLocalOfferingForRequest(
  input: LocalPersistentRequestQuery,
  db: LocalCatalogueQueryDatabase = prisma,
): Promise<LocalPersistentRequestMatch | null> {
  const config = getLocalConfig();
  if (!config.enabled || config.catalogueMode !== "persistent") return null;
  const { offeringId, coverageId, reviewKeyId, ...criteria } = input;
  const query = localSearchV2Schema.parse({
    ...criteria,
    catalogueVersion: 2,
    limit: 1,
  });
  const keyId = reviewKeyId ?? getLocalCatalogueActiveKeyId();
  const result = await readEligible(
    query,
    { selectedOfferingId: offeringId, selectedCoverageId: coverageId },
    db,
  );
  const row = result.results[0];
  if (!row || row.offeringId !== offeringId || row.coverageId !== coverageId)
    return null;
  return {
    offering: publicOffering(row, query),
    reviewFacts: reviewFacts(row, query, keyId),
    eligibilityCheckedAt: result.checkedAt,
  };
}
