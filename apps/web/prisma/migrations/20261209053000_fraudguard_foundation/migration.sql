-- Additive FraudGuard foundation. This migration has no dependency on legacy
-- application tables, so it can be applied alone to fraudguard_sandbox.
-- Tenant, organisation, invoice and actor references are logical references;
-- the service validates membership and ownership before entering a transaction.
-- No RLS is enabled in this slice. Do not infer database role isolation from a
-- tenant column: all reads/writes require explicit authorised scope filters.

CREATE TABLE "fraudguard_cases" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "organisationId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "participantId" TEXT NOT NULL,
  "inputDigest" TEXT NOT NULL,
  "invoiceVersion" INTEGER NOT NULL,
  "invoiceTotalCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'AUD',
  "rulesVersion" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "version" INTEGER NOT NULL DEFAULT 1,
  "findingsJson" JSONB NOT NULL,
  "snapshotJson" JSONB NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fraudguard_cases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fraudguard_cases_required_refs" CHECK (
    length(btrim("tenantId")) > 0 AND length(btrim("organisationId")) > 0
    AND length(btrim("invoiceId")) > 0 AND length(btrim("participantId")) > 0
    AND length(btrim("createdById")) > 0 AND length(btrim("rulesVersion")) > 0
  ),
  CONSTRAINT "fraudguard_cases_digest_check" CHECK ("inputDigest" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "fraudguard_cases_versions_check" CHECK ("invoiceVersion" > 0 AND "version" > 0),
  CONSTRAINT "fraudguard_cases_total_check" CHECK ("invoiceTotalCents" >= 0),
  CONSTRAINT "fraudguard_cases_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$'),
  CONSTRAINT "fraudguard_cases_findings_check" CHECK (jsonb_typeof("findingsJson") = 'array'),
  CONSTRAINT "fraudguard_cases_snapshot_check" CHECK (jsonb_typeof("snapshotJson") = 'object')
);

CREATE UNIQUE INDEX "fraudguard_cases_assessment_key"
  ON "fraudguard_cases"("tenantId", "organisationId", "invoiceId", "inputDigest");
CREATE UNIQUE INDEX "fraudguard_cases_scope_id_key"
  ON "fraudguard_cases"("tenantId", "organisationId", "id");
CREATE INDEX "fraudguard_cases_scope_status_idx"
  ON "fraudguard_cases"("tenantId", "organisationId", "status");
CREATE INDEX "fraudguard_cases_scope_participant_idx"
  ON "fraudguard_cases"("tenantId", "organisationId", "participantId");

CREATE TABLE "fraudguard_case_events" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "organisationId" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "payloadJson" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fraudguard_case_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fraudguard_case_events_version_check" CHECK ("version" > 0),
  CONSTRAINT "fraudguard_case_events_required_refs" CHECK (
    length(btrim("actorUserId")) > 0 AND length(btrim("kind")) > 0
  ),
  CONSTRAINT "fraudguard_case_events_payload_check" CHECK (jsonb_typeof("payloadJson") = 'object'),
  CONSTRAINT "fraudguard_case_events_scope_case_fkey"
    FOREIGN KEY ("tenantId", "organisationId", "caseId")
    REFERENCES "fraudguard_cases"("tenantId", "organisationId", "id")
    ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "fraudguard_case_events_version_key"
  ON "fraudguard_case_events"("tenantId", "organisationId", "caseId", "version");
CREATE INDEX "fraudguard_case_events_scope_created_idx"
  ON "fraudguard_case_events"("tenantId", "organisationId", "caseId", "createdAt");

CREATE TABLE "fraudguard_reviewer_grants" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "organisationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "grantedByUserId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "revokedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fraudguard_reviewer_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fraudguard_reviewer_grants_required_refs" CHECK (
    length(btrim("tenantId")) > 0 AND length(btrim("organisationId")) > 0
    AND length(btrim("userId")) > 0 AND length(btrim("grantedByUserId")) > 0
    AND length(btrim("reason")) > 0
  ),
  CONSTRAINT "fraudguard_reviewer_grants_expiry_check" CHECK ("expiresAt" > "createdAt"),
  CONSTRAINT "fraudguard_reviewer_grants_revocation_check"
    CHECK ("revokedAt" IS NULL OR "revokedAt" >= "createdAt")
);

CREATE UNIQUE INDEX "fraudguard_reviewer_grants_scope_user_key"
  ON "fraudguard_reviewer_grants"("tenantId", "organisationId", "userId");
CREATE INDEX "fraudguard_reviewer_grants_scope_expiry_idx"
  ON "fraudguard_reviewer_grants"("tenantId", "organisationId", "expiresAt");

CREATE TABLE "fraudguard_payment_events" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "organisationId" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "environment" TEXT NOT NULL DEFAULT 'sandbox',
  "accountId" TEXT NOT NULL,
  "externalEventId" TEXT NOT NULL,
  "externalObjectId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL,
  "amountMinor" INTEGER,
  "currency" TEXT,
  "paymentStatus" TEXT,
  "rawPayloadHash" TEXT NOT NULL,
  "verification" TEXT NOT NULL DEFAULT 'provider_signature',
  "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fraudguard_payment_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fraudguard_payment_events_required_refs" CHECK (
    length(btrim("tenantId")) > 0 AND length(btrim("organisationId")) > 0
    AND length(btrim("accountId")) > 0 AND length(btrim("externalEventId")) > 0
    AND length(btrim("externalObjectId")) > 0 AND length(btrim("eventType")) > 0
  ),
  CONSTRAINT "fraudguard_payment_events_source_check" CHECK ("source" IN ('stripe', 'paypal')),
  -- This release accepts test/sandbox processor observations only.
  CONSTRAINT "fraudguard_payment_events_environment_check" CHECK ("environment" = 'sandbox'),
  CONSTRAINT "fraudguard_payment_events_amount_check" CHECK ("amountMinor" IS NULL OR "amountMinor" >= 0),
  CONSTRAINT "fraudguard_payment_events_currency_check" CHECK ("currency" IS NULL OR "currency" ~ '^[A-Z]{3}$'),
  CONSTRAINT "fraudguard_payment_events_hash_check" CHECK ("rawPayloadHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "fraudguard_payment_events_verification_check" CHECK ("verification" = 'provider_signature')
);

CREATE UNIQUE INDEX "fraudguard_payment_events_identity_key"
  ON "fraudguard_payment_events"("source", "environment", "accountId", "externalEventId");
CREATE INDEX "fraudguard_payment_events_scope_time_idx"
  ON "fraudguard_payment_events"("tenantId", "organisationId", "occurredAt");

-- Append-only evidence is enforced even if a future application path attempts
-- an update/delete. A database administrator can still change the schema; this
-- is evidence preservation, not a claim of tamper-proof storage.
CREATE FUNCTION "fraudguard_reject_immutable_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'FraudGuard evidence records are append-only'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "fraudguard_case_events_append_only"
BEFORE UPDATE OR DELETE ON "fraudguard_case_events"
FOR EACH ROW EXECUTE FUNCTION "fraudguard_reject_immutable_change"();

CREATE TRIGGER "fraudguard_payment_events_append_only"
BEFORE UPDATE OR DELETE ON "fraudguard_payment_events"
FOR EACH ROW EXECUTE FUNCTION "fraudguard_reject_immutable_change"();
