-- CreateEnum
CREATE TYPE "LocalCatalogueStatus" AS ENUM ('UNPUBLISHED', 'PUBLISHED', 'SUSPENDED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "LocalPublicationOutcome" AS ENUM ('APPROVED', 'CHANGES_REQUESTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "LocalDeliveryMode" AS ENUM ('AT_PARTICIPANT', 'AT_PROVIDER', 'REMOTE', 'UNSPECIFIED');

-- CreateEnum
CREATE TYPE "LocalFeatureKind" AS ENUM ('ACCESS', 'COMMUNICATION');

-- CreateEnum
CREATE TYPE "LocalFeatureValue" AS ENUM ('SUPPORTED', 'NOT_SUPPORTED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "LocalAssertionBasis" AS ENUM ('PROVIDER_DECLARED', 'EVIDENCE_REVIEWED');

-- AlterTable
ALTER TABLE "provider_capability_evidence" ADD COLUMN     "localEvidenceVersion" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "local_catalogue_entries" (
    "offeringId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "status" "LocalCatalogueStatus" NOT NULL DEFAULT 'UNPUBLISHED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "currentDecisionId" TEXT,
    "withdrawnAt" TIMESTAMPTZ(3),
    "suspensionReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "local_catalogue_entries_pkey" PRIMARY KEY ("offeringId")
);

-- CreateTable
CREATE TABLE "local_catalogue_drafts" (
    "offeringId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "contentSchemaVersion" INTEGER NOT NULL DEFAULT 2,
    "sourceOfferingUpdatedAt" TIMESTAMP(3) NOT NULL,
    "content" JSONB NOT NULL,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "local_catalogue_drafts_pkey" PRIMARY KEY ("offeringId")
);

-- CreateTable
CREATE TABLE "local_offering_revisions" (
    "id" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "sourceDraftVersion" INTEGER NOT NULL,
    "organisationName" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "serviceTypeLabel" TEXT NOT NULL,
    "serviceTypeKey" TEXT NOT NULL,
    "publicContentHash" TEXT NOT NULL,
    "projectionVersion" INTEGER NOT NULL DEFAULT 2,
    "normalisationVersion" INTEGER NOT NULL DEFAULT 1,
    "sourceOfferingUpdatedAt" TIMESTAMP(3) NOT NULL,
    "submittedById" TEXT NOT NULL,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "local_offering_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "local_publication_grants" (
    "id" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'mapable_local',
    "purpose" TEXT NOT NULL DEFAULT 'public_catalogue',
    "publicContentHash" TEXT NOT NULL,
    "fieldSetVersion" INTEGER NOT NULL DEFAULT 2,
    "termsVersion" TEXT NOT NULL,
    "authorisedById" TEXT NOT NULL,
    "authorityReceipt" JSONB NOT NULL,
    "authorisedAt" TIMESTAMPTZ(3) NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validUntil" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "revokedById" TEXT,
    "revocationReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "local_publication_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "local_publication_decisions" (
    "id" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "outcome" "LocalPublicationOutcome" NOT NULL,
    "publicContentHash" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "authorityReceipt" JSONB NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "reason" TEXT,
    "decidedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMPTZ(3),

    CONSTRAINT "local_publication_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "local_coverages" (
    "id" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "coverageKey" TEXT NOT NULL,
    "suburbKey" TEXT NOT NULL,
    "stateCode" TEXT NOT NULL DEFAULT '',
    "sourceLabel" TEXT NOT NULL,
    "scopeLabel" TEXT NOT NULL,
    "deliveryMode" "LocalDeliveryMode" NOT NULL DEFAULT 'UNSPECIFIED',
    "assertedAt" TIMESTAMPTZ(3) NOT NULL,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "disputedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "local_coverages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "local_feature_assertions" (
    "id" TEXT NOT NULL,
    "coverageId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "kind" "LocalFeatureKind" NOT NULL,
    "featureKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value" "LocalFeatureValue" NOT NULL,
    "basis" "LocalAssertionBasis" NOT NULL,
    "assertedAt" TIMESTAMPTZ(3),
    "validFrom" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "sourceEvidenceId" TEXT,
    "expectedEvidenceVersion" INTEGER,
    "evidenceScopeReviewedAt" TIMESTAMPTZ(3),
    "evidenceScopeReviewerId" TEXT,
    "evidenceScopeReceipt" JSONB,
    "revokedAt" TIMESTAMPTZ(3),
    "disputedAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "local_feature_assertions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "local_catalogue_command_receipts" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "idempotencyKeyHash" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "response" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "local_catalogue_command_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "local_catalogue_entries_currentDecisionId_key" ON "local_catalogue_entries"("currentDecisionId");

-- CreateIndex
CREATE INDEX "local_catalogue_entries_organisationId_status_offeringId_idx" ON "local_catalogue_entries"("organisationId", "status", "offeringId");

-- CreateIndex
CREATE UNIQUE INDEX "local_catalogue_entries_offeringId_organisationId_key" ON "local_catalogue_entries"("offeringId", "organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "local_catalogue_entries_currentDecisionId_offeringId_organi_key" ON "local_catalogue_entries"("currentDecisionId", "offeringId", "organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "local_catalogue_drafts_offeringId_organisationId_key" ON "local_catalogue_drafts"("offeringId", "organisationId");

-- CreateIndex
CREATE INDEX "local_offering_revisions_organisationId_submittedAt_id_idx" ON "local_offering_revisions"("organisationId", "submittedAt", "id");

-- CreateIndex
CREATE INDEX "local_offering_revisions_serviceTypeKey_id_idx" ON "local_offering_revisions"("serviceTypeKey", "id");

-- CreateIndex
CREATE UNIQUE INDEX "local_offering_revisions_offeringId_revisionNumber_key" ON "local_offering_revisions"("offeringId", "revisionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "local_offering_revisions_offeringId_sourceDraftVersion_key" ON "local_offering_revisions"("offeringId", "sourceDraftVersion");

-- CreateIndex
CREATE UNIQUE INDEX "local_offering_revisions_id_offeringId_organisationId_key" ON "local_offering_revisions"("id", "offeringId", "organisationId");

-- CreateIndex
CREATE INDEX "local_publication_grants_organisationId_validUntil_idx" ON "local_publication_grants"("organisationId", "validUntil");

-- CreateIndex
CREATE INDEX "local_publication_grants_revisionId_revokedAt_idx" ON "local_publication_grants"("revisionId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "local_publication_grants_id_revisionId_offeringId_organisat_key" ON "local_publication_grants"("id", "revisionId", "offeringId", "organisationId");

-- CreateIndex
CREATE INDEX "local_publication_decisions_organisationId_outcome_decidedA_idx" ON "local_publication_decisions"("organisationId", "outcome", "decidedAt", "id");

-- CreateIndex
CREATE INDEX "local_publication_decisions_grantId_decidedAt_idx" ON "local_publication_decisions"("grantId", "decidedAt");

-- CreateIndex
CREATE UNIQUE INDEX "local_publication_decisions_id_offeringId_organisationId_key" ON "local_publication_decisions"("id", "offeringId", "organisationId");

-- CreateIndex
CREATE INDEX "local_coverages_suburbKey_stateCode_revisionId_idx" ON "local_coverages"("suburbKey", "stateCode", "revisionId");

-- CreateIndex
CREATE INDEX "local_coverages_revisionId_deliveryMode_idx" ON "local_coverages"("revisionId", "deliveryMode");

-- CreateIndex
CREATE INDEX "local_coverages_expiresAt_idx" ON "local_coverages"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "local_coverages_revisionId_coverageKey_key" ON "local_coverages"("revisionId", "coverageKey");

-- CreateIndex
CREATE UNIQUE INDEX "local_coverages_id_organisationId_key" ON "local_coverages"("id", "organisationId");

-- CreateIndex
CREATE INDEX "local_feature_assertions_sourceEvidenceId_expectedEvidenceV_idx" ON "local_feature_assertions"("sourceEvidenceId", "expectedEvidenceVersion");

-- CreateIndex
CREATE INDEX "local_feature_assertions_expiresAt_idx" ON "local_feature_assertions"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "local_feature_assertions_coverageId_kind_featureKey_key" ON "local_feature_assertions"("coverageId", "kind", "featureKey");

-- CreateIndex
CREATE INDEX "local_catalogue_command_receipts_organisationId_createdAt_idx" ON "local_catalogue_command_receipts"("organisationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "local_catalogue_command_receipts_actorUserId_operation_idem_key" ON "local_catalogue_command_receipts"("actorUserId", "operation", "idempotencyKeyHash");

-- CreateIndex
CREATE UNIQUE INDEX "provider_capability_evidence_id_organisationId_key" ON "provider_capability_evidence"("id", "organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "provider_service_offerings_id_organisationId_key" ON "provider_service_offerings"("id", "organisationId");

-- AddForeignKey
ALTER TABLE "local_catalogue_entries" ADD CONSTRAINT "local_catalogue_entries_offeringId_organisationId_fkey" FOREIGN KEY ("offeringId", "organisationId") REFERENCES "provider_service_offerings"("id", "organisationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "local_catalogue_entries" ADD CONSTRAINT "local_catalogue_entries_currentDecisionId_offeringId_organ_fkey" FOREIGN KEY ("currentDecisionId", "offeringId", "organisationId") REFERENCES "local_publication_decisions"("id", "offeringId", "organisationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "local_catalogue_drafts" ADD CONSTRAINT "local_catalogue_drafts_offeringId_organisationId_fkey" FOREIGN KEY ("offeringId", "organisationId") REFERENCES "local_catalogue_entries"("offeringId", "organisationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "local_catalogue_drafts" ADD CONSTRAINT "local_catalogue_drafts_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_offering_revisions" ADD CONSTRAINT "local_offering_revisions_offeringId_organisationId_fkey" FOREIGN KEY ("offeringId", "organisationId") REFERENCES "provider_service_offerings"("id", "organisationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "local_offering_revisions" ADD CONSTRAINT "local_offering_revisions_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_publication_grants" ADD CONSTRAINT "local_publication_grants_revisionId_offeringId_organisatio_fkey" FOREIGN KEY ("revisionId", "offeringId", "organisationId") REFERENCES "local_offering_revisions"("id", "offeringId", "organisationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "local_publication_grants" ADD CONSTRAINT "local_publication_grants_authorisedById_fkey" FOREIGN KEY ("authorisedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_publication_grants" ADD CONSTRAINT "local_publication_grants_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_publication_decisions" ADD CONSTRAINT "local_publication_decisions_grantId_revisionId_offeringId__fkey" FOREIGN KEY ("grantId", "revisionId", "offeringId", "organisationId") REFERENCES "local_publication_grants"("id", "revisionId", "offeringId", "organisationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "local_publication_decisions" ADD CONSTRAINT "local_publication_decisions_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_coverages" ADD CONSTRAINT "local_coverages_revisionId_offeringId_organisationId_fkey" FOREIGN KEY ("revisionId", "offeringId", "organisationId") REFERENCES "local_offering_revisions"("id", "offeringId", "organisationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "local_feature_assertions" ADD CONSTRAINT "local_feature_assertions_coverageId_organisationId_fkey" FOREIGN KEY ("coverageId", "organisationId") REFERENCES "local_coverages"("id", "organisationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "local_feature_assertions" ADD CONSTRAINT "local_feature_assertions_sourceEvidenceId_organisationId_fkey" FOREIGN KEY ("sourceEvidenceId", "organisationId") REFERENCES "provider_capability_evidence"("id", "organisationId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "local_feature_assertions" ADD CONSTRAINT "local_feature_assertions_evidenceScopeReviewerId_fkey" FOREIGN KEY ("evidenceScopeReviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_catalogue_command_receipts" ADD CONSTRAINT "local_catalogue_command_receipts_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "local_catalogue_command_receipts" ADD CONSTRAINT "local_catalogue_command_receipts_offeringId_organisationId_fkey" FOREIGN KEY ("offeringId", "organisationId") REFERENCES "local_catalogue_entries"("offeringId", "organisationId") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Local catalogue invariants deliberately use no time-dependent partial indexes.
-- Read policy still checks expiry at a fresh statement timestamp after lock waits.
CREATE INDEX "local_catalogue_offering_id_c_idx"
  ON "local_catalogue_entries" ("offeringId" COLLATE "C");

ALTER TABLE "local_catalogue_entries" ADD CONSTRAINT "local_entry_state_check"
  CHECK (version >= 0 AND (status <> 'PUBLISHED' OR "currentDecisionId" IS NOT NULL));
ALTER TABLE "local_catalogue_drafts" ADD CONSTRAINT "local_draft_version_check"
  CHECK (version > 0 AND "contentSchemaVersion" = 2 AND jsonb_typeof(content) = 'object'
    AND content -> 'version' = '2'::jsonb);
ALTER TABLE "local_offering_revisions" ADD CONSTRAINT "local_revision_projection_check"
  CHECK ("revisionNumber" > 0 AND "sourceDraftVersion" > 0 AND "projectionVersion" = 2
    AND "normalisationVersion" = 1 AND "publicContentHash" ~ '^[a-f0-9]{64}$'
    AND length(title) BETWEEN 1 AND 120 AND length(description) BETWEEN 1 AND 2000
    AND length("organisationName") BETWEEN 1 AND 200
    AND length("serviceTypeKey") BETWEEN 1 AND 100);
ALTER TABLE "local_publication_grants" ADD CONSTRAINT "local_grant_scope_dates_check"
  CHECK (channel = 'mapable_local' AND purpose = 'public_catalogue' AND "fieldSetVersion" = 2
    AND version > 0 AND "publicContentHash" ~ '^[a-f0-9]{64}$'
    AND jsonb_typeof("authorityReceipt") = 'object' AND length("termsVersion") BETWEEN 1 AND 64
    AND isfinite("authorisedAt") AND isfinite("validFrom") AND isfinite("validUntil")
    AND "validFrom" >= "authorisedAt" AND "validUntil" > "validFrom"
    AND "validUntil" <= "authorisedAt" + interval '8760 hours'
    AND ("revokedAt" IS NULL OR (isfinite("revokedAt") AND "revocationReason" IS NOT NULL)));
ALTER TABLE "local_publication_decisions" ADD CONSTRAINT "local_decision_dates_check"
  CHECK (jsonb_typeof("authorityReceipt") = 'object' AND "publicContentHash" ~ '^[a-f0-9]{64}$'
    AND isfinite("decidedAt") AND (outcome <> 'APPROVED' OR
      ("validUntil" IS NOT NULL AND isfinite("validUntil") AND "validUntil" > "decidedAt")));
ALTER TABLE "local_coverages" ADD CONSTRAINT "local_coverage_scope_dates_check"
  CHECK ("stateCode" IN ('','ACT','NSW','NT','QLD','SA','TAS','VIC','WA')
    AND length("suburbKey") BETWEEN 1 AND 100 AND length("coverageKey") BETWEEN 1 AND 128
    AND length("scopeLabel") BETWEEN 1 AND 200 AND length("sourceLabel") BETWEEN 1 AND 200
    AND version > 0 AND isfinite("assertedAt") AND isfinite("validFrom") AND isfinite("expiresAt")
    AND "validFrom" >= "assertedAt" AND "expiresAt" > "validFrom"
    AND "expiresAt" <= "assertedAt" + interval '2160 hours');
ALTER TABLE "local_feature_assertions" ADD CONSTRAINT "local_assertion_dates_scope_check"
  CHECK (version > 0 AND length("featureKey") BETWEEN 1 AND 80 AND length(label) BETWEEN 1 AND 120
    AND ("assertedAt" IS NULL OR isfinite("assertedAt"))
    AND ("validFrom" IS NULL OR isfinite("validFrom"))
    AND ("expiresAt" IS NULL OR isfinite("expiresAt"))
    AND (value <> 'SUPPORTED' OR ("assertedAt" IS NOT NULL AND "validFrom" IS NOT NULL
      AND "expiresAt" IS NOT NULL AND "validFrom" >= "assertedAt"
      AND "expiresAt" > "validFrom" AND "expiresAt" <= "assertedAt" + interval '2160 hours'))
    AND ((basis = 'PROVIDER_DECLARED' AND "sourceEvidenceId" IS NULL
      AND "expectedEvidenceVersion" IS NULL AND "evidenceScopeReviewedAt" IS NULL
      AND "evidenceScopeReviewerId" IS NULL AND "evidenceScopeReceipt" IS NULL)
    OR (basis = 'EVIDENCE_REVIEWED' AND "sourceEvidenceId" IS NOT NULL
      AND "expectedEvidenceVersion" IS NOT NULL AND "expectedEvidenceVersion" > 0
      AND (("evidenceScopeReviewedAt" IS NULL AND "evidenceScopeReviewerId" IS NULL
        AND "evidenceScopeReceipt" IS NULL)
      OR ("evidenceScopeReviewedAt" IS NOT NULL AND isfinite("evidenceScopeReviewedAt")
        AND "evidenceScopeReviewerId" IS NOT NULL AND "evidenceScopeReceipt" IS NOT NULL
        AND jsonb_typeof("evidenceScopeReceipt") = 'object')))));

-- Any source mutation invalidates the reviewed version, including non-Prisma SQL.
CREATE FUNCTION local_catalogue_evidence_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."localEvidenceVersion" := OLD."localEvidenceVersion" + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER local_catalogue_evidence_version
  BEFORE UPDATE ON "provider_capability_evidence"
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_evidence_version();

-- Public facts are created before permission; no extra claims can be appended
-- under an existing provider-approved public content hash.
CREATE FUNCTION local_catalogue_guard_fact_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE revision_id text;
BEGIN
  IF TG_TABLE_NAME = 'local_coverages' THEN
    revision_id := NEW."revisionId";
  ELSE
    SELECT "revisionId" INTO revision_id FROM local_coverages WHERE id = NEW."coverageId";
  END IF;
  IF EXISTS (SELECT 1 FROM local_publication_grants WHERE "revisionId" = revision_id) THEN
    RAISE EXCEPTION 'LOCAL_FACTS_ALREADY_AUTHORISED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER local_coverage_insert_guard BEFORE INSERT ON local_coverages
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_guard_fact_insert();
CREATE TRIGGER local_assertion_insert_guard BEFORE INSERT ON local_feature_assertions
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_guard_fact_insert();

CREATE FUNCTION local_catalogue_guard_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE fixed_old jsonb; fixed_new jsonb; revision_id text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LOCAL_HISTORY_REQUIRES_ARCHIVE' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME IN ('local_offering_revisions','local_publication_decisions','local_catalogue_command_receipts') THEN
    RAISE EXCEPTION 'LOCAL_HISTORY_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'local_publication_grants' THEN
    fixed_old := to_jsonb(OLD) - ARRAY['revokedAt','revokedById','revocationReason','version'];
    fixed_new := to_jsonb(NEW) - ARRAY['revokedAt','revokedById','revocationReason','version'];
    IF fixed_new IS DISTINCT FROM fixed_old
      OR (OLD."revokedAt" IS NOT NULL AND
        (NEW."revokedAt",NEW."revokedById",NEW."revocationReason") IS DISTINCT FROM
        (OLD."revokedAt",OLD."revokedById",OLD."revocationReason"))
      OR (NEW."revokedAt" IS NULL AND (NEW."revokedById" IS NOT NULL OR NEW."revocationReason" IS NOT NULL)) THEN
      RAISE EXCEPTION 'LOCAL_GRANT_REQUIRES_NEW_PERMISSION' USING ERRCODE = '23514';
    END IF;
    NEW.version := OLD.version + 1;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'local_feature_assertions' THEN
    fixed_old := to_jsonb(OLD) - ARRAY['revokedAt','disputedAt','version','evidenceScopeReviewedAt','evidenceScopeReviewerId','evidenceScopeReceipt'];
    fixed_new := to_jsonb(NEW) - ARRAY['revokedAt','disputedAt','version','evidenceScopeReviewedAt','evidenceScopeReviewerId','evidenceScopeReceipt'];
    IF (NEW."evidenceScopeReviewedAt",NEW."evidenceScopeReviewerId",NEW."evidenceScopeReceipt") IS DISTINCT FROM
       (OLD."evidenceScopeReviewedAt",OLD."evidenceScopeReviewerId",OLD."evidenceScopeReceipt") THEN
      SELECT "revisionId" INTO revision_id FROM local_coverages WHERE id = OLD."coverageId";
      IF OLD."evidenceScopeReviewedAt" IS NOT NULL OR OLD.basis <> 'EVIDENCE_REVIEWED'
        OR NEW."evidenceScopeReviewedAt" IS NULL OR NEW."evidenceScopeReviewerId" IS NULL
        OR NEW."evidenceScopeReceipt" IS NULL
        OR EXISTS (SELECT 1 FROM local_publication_decisions WHERE "revisionId" = revision_id AND outcome = 'APPROVED') THEN
        RAISE EXCEPTION 'LOCAL_EVIDENCE_SCOPE_IMMUTABLE' USING ERRCODE = '23514';
      END IF;
    END IF;
  ELSE
    fixed_old := to_jsonb(OLD) - ARRAY['revokedAt','disputedAt','version'];
    fixed_new := to_jsonb(NEW) - ARRAY['revokedAt','disputedAt','version'];
  END IF;
  IF fixed_old IS DISTINCT FROM fixed_new
    OR (OLD."revokedAt" IS NOT NULL AND NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt")
    OR (OLD."disputedAt" IS NOT NULL AND NEW."disputedAt" IS DISTINCT FROM OLD."disputedAt") THEN
    RAISE EXCEPTION 'LOCAL_PUBLIC_FACT_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  NEW.version := OLD.version + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER local_revision_immutable BEFORE UPDATE OR DELETE ON local_offering_revisions
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_guard_immutable();
CREATE TRIGGER local_grant_immutable BEFORE UPDATE OR DELETE ON local_publication_grants
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_guard_immutable();
CREATE TRIGGER local_decision_immutable BEFORE UPDATE OR DELETE ON local_publication_decisions
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_guard_immutable();
CREATE TRIGGER local_coverage_immutable BEFORE UPDATE OR DELETE ON local_coverages
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_guard_immutable();
CREATE TRIGGER local_assertion_immutable BEFORE UPDATE OR DELETE ON local_feature_assertions
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_guard_immutable();
CREATE TRIGGER local_receipt_immutable BEFORE UPDATE OR DELETE ON local_catalogue_command_receipts
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_guard_immutable();

CREATE FUNCTION local_catalogue_guard_lineage() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE reference_hash text; reference_until timestamptz; reference_outcome "LocalPublicationOutcome";
BEGIN
  IF TG_TABLE_NAME = 'local_publication_grants' THEN
    SELECT "publicContentHash" INTO reference_hash FROM local_offering_revisions WHERE id = NEW."revisionId";
  ELSIF TG_TABLE_NAME = 'local_publication_decisions' THEN
    SELECT "publicContentHash", "validUntil" INTO reference_hash, reference_until FROM local_publication_grants WHERE id = NEW."grantId";
    IF NEW.outcome = 'APPROVED' AND NEW."validUntil" > reference_until THEN
      RAISE EXCEPTION 'LOCAL_APPROVAL_EXCEEDS_PERMISSION' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF TG_OP = 'UPDATE' AND (NEW."offeringId",NEW."organisationId",NEW."createdAt") IS DISTINCT FROM
       (OLD."offeringId",OLD."organisationId",OLD."createdAt") THEN
      RAISE EXCEPTION 'LOCAL_ENTRY_IDENTITY_IMMUTABLE' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.version < OLD.version OR NEW.version > OLD.version + 1) THEN
      RAISE EXCEPTION 'LOCAL_ENTRY_VERSION_INVALID' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.status,NEW."currentDecisionId") IS DISTINCT FROM (OLD.status,OLD."currentDecisionId")
       AND NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'LOCAL_ENTRY_VERSION_REQUIRED' USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'PUBLISHED' THEN
      SELECT outcome INTO reference_outcome FROM local_publication_decisions WHERE id = NEW."currentDecisionId";
      IF reference_outcome IS DISTINCT FROM 'APPROVED'::"LocalPublicationOutcome" THEN
        RAISE EXCEPTION 'LOCAL_ENTRY_REQUIRES_APPROVAL' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF reference_hash IS NULL OR reference_hash <> NEW."publicContentHash" THEN
    RAISE EXCEPTION 'LOCAL_PUBLIC_HASH_MISMATCH' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER local_grant_lineage BEFORE INSERT ON local_publication_grants
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_guard_lineage();
CREATE TRIGGER local_decision_lineage BEFORE INSERT ON local_publication_decisions
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_guard_lineage();
CREATE TRIGGER local_entry_lineage BEFORE INSERT OR UPDATE ON local_catalogue_entries
  FOR EACH ROW EXECUTE FUNCTION local_catalogue_guard_lineage();
