-- Run only against a disposable synthetic database. Catalog assertions and the
-- source-version probe are read/rollback verification, never a schema repair.
BEGIN;
DO $$
DECLARE
  missing text;
  fixture_org text := 'synthetic-invariant-' || md5(clock_timestamp()::text || random()::text);
  fixture_source text := fixture_org || '-evidence';
  actual_version integer;
BEGIN
  IF current_database() NOT IN ('mapable_local_catalogue_synthetic', 'mapable_local_catalogue_upgrade_synthetic') THEN
    RAISE EXCEPTION 'Explicit disposable synthetic database required';
  END IF;

  SELECT string_agg(expected.table_name, ', ') INTO missing FROM (VALUES
    ('local_catalogue_entries'), ('local_catalogue_drafts'), ('local_offering_revisions'),
    ('local_publication_grants'), ('local_publication_decisions'), ('local_coverages'),
    ('local_feature_assertions'), ('local_catalogue_command_receipts')
  ) AS expected(table_name)
  WHERE to_regclass('public.' || expected.table_name) IS NULL;
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing catalogue tables: %', missing; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_index AS ix
    JOIN pg_class AS idx ON idx.oid = ix.indexrelid
    JOIN pg_class AS tbl ON tbl.oid = ix.indrelid
    JOIN pg_namespace AS ns ON ns.oid = tbl.relnamespace
    JOIN pg_collation AS collation_info ON collation_info.oid = ix.indcollation[0]
    JOIN pg_attribute AS column_info ON column_info.attrelid = tbl.oid AND column_info.attnum = ix.indkey[0]
    WHERE idx.relname = 'local_catalogue_offering_id_c_idx' AND ns.nspname = 'public'
      AND tbl.relname = 'local_catalogue_entries' AND column_info.attname = 'offeringId'
      AND collation_info.collname = 'C' AND ix.indisvalid AND ix.indisready
      AND ix.indnkeyatts = 1 AND ix.indpred IS NULL
  ) THEN RAISE EXCEPTION 'Required valid offering-ID C-collation index is missing or changed'; END IF;

  SELECT string_agg(expected.trigger_name, ', ') INTO missing FROM (VALUES
    ('provider_capability_evidence', 'local_catalogue_evidence_version', 'local_catalogue_evidence_version'),
    ('local_coverages', 'local_coverage_insert_guard', 'local_catalogue_guard_fact_insert'),
    ('local_feature_assertions', 'local_assertion_insert_guard', 'local_catalogue_guard_fact_insert'),
    ('local_offering_revisions', 'local_revision_immutable', 'local_catalogue_guard_immutable'),
    ('local_publication_grants', 'local_grant_immutable', 'local_catalogue_guard_immutable'),
    ('local_publication_decisions', 'local_decision_immutable', 'local_catalogue_guard_immutable'),
    ('local_coverages', 'local_coverage_immutable', 'local_catalogue_guard_immutable'),
    ('local_feature_assertions', 'local_assertion_immutable', 'local_catalogue_guard_immutable'),
    ('local_catalogue_command_receipts', 'local_receipt_immutable', 'local_catalogue_guard_immutable'),
    ('local_publication_grants', 'local_grant_lineage', 'local_catalogue_guard_lineage'),
    ('local_publication_decisions', 'local_decision_lineage', 'local_catalogue_guard_lineage'),
    ('local_catalogue_entries', 'local_entry_lineage', 'local_catalogue_guard_lineage')
  ) AS expected(table_name, trigger_name, function_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_trigger AS trigger_info
    JOIN pg_class AS tbl ON tbl.oid = trigger_info.tgrelid
    JOIN pg_namespace AS ns ON ns.oid = tbl.relnamespace
    JOIN pg_proc AS function_info ON function_info.oid = trigger_info.tgfoid
    WHERE ns.nspname = 'public' AND tbl.relname = expected.table_name
      AND trigger_info.tgname = expected.trigger_name AND function_info.proname = expected.function_name
      AND NOT trigger_info.tgisinternal AND trigger_info.tgenabled IN ('O', 'A')
      AND (trigger_info.tgtype & 1) = 1 AND (trigger_info.tgtype & 2) = 2
  );
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing, disabled or mismatched catalogue triggers: %', missing; END IF;

  SELECT string_agg(expected.constraint_name, ', ') INTO missing FROM (VALUES
    ('local_catalogue_entries', 'local_entry_state_check'),
    ('local_catalogue_drafts', 'local_draft_version_check'),
    ('local_offering_revisions', 'local_revision_projection_check'),
    ('local_publication_grants', 'local_grant_scope_dates_check'),
    ('local_publication_decisions', 'local_decision_dates_check'),
    ('local_coverages', 'local_coverage_scope_dates_check'),
    ('local_feature_assertions', 'local_assertion_dates_scope_check')
  ) AS expected(table_name, constraint_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_constraint AS constraint_info
    JOIN pg_class AS tbl ON tbl.oid = constraint_info.conrelid
    JOIN pg_namespace AS ns ON ns.oid = tbl.relnamespace
    WHERE ns.nspname = 'public' AND tbl.relname = expected.table_name
      AND constraint_info.conname = expected.constraint_name AND constraint_info.contype = 'c'
      AND constraint_info.convalidated
  );
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing or unvalidated catalogue CHECK constraints: %', missing; END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'provider_capability_evidence'
      AND column_name = 'localEvidenceVersion' AND udt_name = 'int4'
      AND is_nullable = 'NO' AND column_default ~ '^1(::integer)?$') THEN
    RAISE EXCEPTION 'Evidence version must be a required integer with default 1';
  END IF;

  -- The inherited Core schema declares this relation, but older migration
  -- history omitted it. Care owner reads include shifts even for private drafts.
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'CareShift'
      AND column_name = 'careBookingId' AND udt_name = 'text'
      AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'CareShift.careBookingId must exist as nullable text';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_index AS ix
    JOIN pg_class AS idx ON idx.oid = ix.indexrelid
    JOIN pg_attribute AS column_info ON column_info.attrelid = ix.indrelid
      AND column_info.attnum = ix.indkey[0]
    WHERE ix.indrelid = 'public."CareShift"'::regclass
      AND idx.relname = 'CareShift_careBookingId_idx'
      AND column_info.attname = 'careBookingId'
      AND ix.indisvalid AND ix.indisready
      AND ix.indnkeyatts = 1 AND ix.indpred IS NULL
  ) THEN RAISE EXCEPTION 'CareShift booking relation index is missing or changed'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint AS relation
    WHERE relation.conrelid = 'public."CareShift"'::regclass
      AND relation.confrelid = 'public.care_bookings'::regclass
      AND relation.conname = 'CareShift_careBookingId_fkey'
      AND relation.contype = 'f' AND relation.convalidated
      AND relation.confdeltype = 'n' AND relation.confupdtype = 'c'
      AND relation.conkey = ARRAY[(SELECT attnum FROM pg_attribute
        WHERE attrelid = 'public."CareShift"'::regclass AND attname = 'careBookingId')]
      AND relation.confkey = ARRAY[(SELECT attnum FROM pg_attribute
        WHERE attrelid = 'public.care_bookings'::regclass AND attname = 'id')]
  ) THEN RAISE EXCEPTION 'CareShift booking foreign key must preserve SET NULL/CASCADE semantics'; END IF;

  INSERT INTO "Organisation" (id, name, "organisationType", "updatedAt")
    VALUES (fixture_org, 'Synthetic invariant fixture', 'care_provider', CURRENT_TIMESTAMP);
  INSERT INTO provider_capability_evidence
    (id, "organisationId", "serviceType", capability, source, "verificationStatus", "updatedAt")
    VALUES (fixture_source, fixture_org, 'synthetic', 'synthetic', 'synthetic invariant probe', 'unverified', CURRENT_TIMESTAMP);
  UPDATE provider_capability_evidence SET "localEvidenceVersion" = 999
    WHERE id = fixture_source RETURNING "localEvidenceVersion" INTO actual_version;
  IF actual_version <> 2 THEN RAISE EXCEPTION 'Caller-controlled evidence version was not replaced by OLD + 1'; END IF;
  UPDATE provider_capability_evidence SET "evidenceSummary" = 'synthetic changed source', "localEvidenceVersion" = -100
    WHERE id = fixture_source RETURNING "localEvidenceVersion" INTO actual_version;
  IF actual_version <> 3 THEN RAISE EXCEPTION 'Canonical source change did not monotonically increment evidence version'; END IF;
END $$;
ROLLBACK;
