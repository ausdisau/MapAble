-- Run only against the isolated fraudguard_sandbox database after applying the
-- FraudGuard migration. All fixtures are synthetic. The inner exception block
-- rolls them back on success as well as failure; no fixture rows are retained.
-- The stale-version check tests optimistic concurrency, not a two-session race.
DO $fraudguard_test$
DECLARE
  checks_passed INTEGER := 0;
  affected INTEGER;
BEGIN
  BEGIN
    INSERT INTO "fraudguard_cases" (
      "id", "tenantId", "organisationId", "invoiceId", "participantId",
      "inputDigest", "invoiceVersion", "invoiceTotalCents", "rulesVersion",
      "findingsJson", "snapshotJson", "createdById"
    ) VALUES (
      'fg-test-case', 'fg-test-tenant-a', 'fg-test-org-a', 'demo-invoice-a', 'demo-participant-a',
      repeat('a', 64), 1, 2500, 'fraudguard-test-v1', '[]', '{"evidenceIds":["demo-evidence-a"]}', 'demo-reviewer-a'
    );
    INSERT INTO "fraudguard_case_events" (
      "id", "tenantId", "organisationId", "caseId", "version", "kind", "actorUserId", "payloadJson"
    ) VALUES (
      'fg-test-event', 'fg-test-tenant-a', 'fg-test-org-a', 'fg-test-case', 1, 'case_created', 'demo-reviewer-a', '{}'
    );
    checks_passed := checks_passed + 1;

    BEGIN
      INSERT INTO "fraudguard_cases" (
        "id", "tenantId", "organisationId", "invoiceId", "participantId",
        "inputDigest", "invoiceVersion", "invoiceTotalCents", "rulesVersion",
        "findingsJson", "snapshotJson", "createdById"
      ) SELECT 'fg-test-duplicate', "tenantId", "organisationId", "invoiceId", "participantId",
        "inputDigest", "invoiceVersion", "invoiceTotalCents", "rulesVersion",
        "findingsJson", "snapshotJson", "createdById"
      FROM "fraudguard_cases" WHERE "id" = 'fg-test-case';
      RAISE EXCEPTION 'FAIL: duplicate assessment accepted';
    EXCEPTION WHEN unique_violation THEN
      checks_passed := checks_passed + 1;
    END;

    INSERT INTO "fraudguard_cases" (
      "id", "tenantId", "organisationId", "invoiceId", "participantId",
      "inputDigest", "invoiceVersion", "invoiceTotalCents", "rulesVersion",
      "findingsJson", "snapshotJson", "createdById"
    ) SELECT 'fg-test-independent', 'fg-test-tenant-b', 'fg-test-org-b', "invoiceId", "participantId",
      "inputDigest", "invoiceVersion", "invoiceTotalCents", "rulesVersion",
      "findingsJson", "snapshotJson", "createdById"
    FROM "fraudguard_cases" WHERE "id" = 'fg-test-case';
    checks_passed := checks_passed + 1;

    BEGIN
      INSERT INTO "fraudguard_case_events" (
        "id", "tenantId", "organisationId", "caseId", "version", "kind", "actorUserId", "payloadJson"
      ) VALUES ('fg-test-cross-tenant', 'fg-test-tenant-b', 'fg-test-org-a', 'fg-test-case', 2, 'review', 'demo-reviewer-a', '{}');
      RAISE EXCEPTION 'FAIL: cross-tenant event accepted';
    EXCEPTION WHEN foreign_key_violation THEN
      checks_passed := checks_passed + 1;
    END;

    BEGIN
      INSERT INTO "fraudguard_case_events" (
        "id", "tenantId", "organisationId", "caseId", "version", "kind", "actorUserId", "payloadJson"
      ) VALUES ('fg-test-cross-org', 'fg-test-tenant-a', 'fg-test-org-b', 'fg-test-case', 2, 'review', 'demo-reviewer-a', '{}');
      RAISE EXCEPTION 'FAIL: cross-organisation event accepted';
    EXCEPTION WHEN foreign_key_violation THEN
      checks_passed := checks_passed + 1;
    END;

    BEGIN
      INSERT INTO "fraudguard_case_events" (
        "id", "tenantId", "organisationId", "caseId", "version", "kind", "actorUserId", "payloadJson"
      ) VALUES ('fg-test-duplicate-version', 'fg-test-tenant-a', 'fg-test-org-a', 'fg-test-case', 1, 'review', 'demo-reviewer-a', '{}');
      RAISE EXCEPTION 'FAIL: duplicate case version accepted';
    EXCEPTION WHEN unique_violation THEN
      checks_passed := checks_passed + 1;
    END;

    BEGIN
      UPDATE "fraudguard_case_events" SET "kind" = 'rewritten' WHERE "id" = 'fg-test-event';
      RAISE EXCEPTION 'FAIL: case event could be rewritten';
    EXCEPTION WHEN SQLSTATE '55000' THEN
      checks_passed := checks_passed + 1;
    END;

    INSERT INTO "fraudguard_payment_events" (
      "id", "tenantId", "organisationId", "source", "accountId", "externalEventId",
      "externalObjectId", "eventType", "occurredAt", "amountMinor", "currency", "rawPayloadHash"
    ) VALUES (
      'fg-test-payment', 'fg-test-tenant-a', 'fg-test-org-a', 'stripe', 'demo-account-a', 'demo-event-a',
      'demo-payment-a', 'payment_intent.succeeded', now(), 2500, 'AUD', repeat('b', 64)
    );
    checks_passed := checks_passed + 1;

    BEGIN
      INSERT INTO "fraudguard_payment_events" (
        "id", "tenantId", "organisationId", "source", "accountId", "externalEventId",
        "externalObjectId", "eventType", "occurredAt", "rawPayloadHash"
      ) VALUES (
        'fg-test-reassigned-payment', 'fg-test-tenant-b', 'fg-test-org-b', 'stripe', 'demo-account-a', 'demo-event-a',
        'demo-payment-a', 'payment_intent.succeeded', now(), repeat('b', 64)
      );
      RAISE EXCEPTION 'FAIL: payment identity reassigned across tenants';
    EXCEPTION WHEN unique_violation THEN
      checks_passed := checks_passed + 1;
    END;

    BEGIN
      UPDATE "fraudguard_payment_events" SET "tenantId" = 'fg-test-tenant-b' WHERE "id" = 'fg-test-payment';
      RAISE EXCEPTION 'FAIL: payment event could be rewritten';
    EXCEPTION WHEN SQLSTATE '55000' THEN
      checks_passed := checks_passed + 1;
    END;
    BEGIN
      DELETE FROM "fraudguard_payment_events" WHERE "id" = 'fg-test-payment';
      RAISE EXCEPTION 'FAIL: payment event could be deleted';
    EXCEPTION WHEN SQLSTATE '55000' THEN
      checks_passed := checks_passed + 1;
    END;

    BEGIN
      INSERT INTO "fraudguard_payment_events" (
        "id", "tenantId", "organisationId", "source", "environment", "accountId", "externalEventId",
        "externalObjectId", "eventType", "occurredAt", "rawPayloadHash"
      ) VALUES (
        'fg-test-live-payment', 'fg-test-tenant-a', 'fg-test-org-a', 'stripe', 'live', 'demo-account-a', 'demo-event-live',
        'demo-payment-a', 'payment_intent.succeeded', now(), repeat('b', 64)
      );
      RAISE EXCEPTION 'FAIL: live payment accepted by sandbox foundation';
    EXCEPTION WHEN check_violation THEN
      checks_passed := checks_passed + 1;
    END;
    BEGIN
      INSERT INTO "fraudguard_payment_events" (
        "id", "tenantId", "organisationId", "source", "accountId", "externalEventId",
        "externalObjectId", "eventType", "occurredAt", "rawPayloadHash", "verification"
      ) VALUES (
        'fg-test-unverified-payment', 'fg-test-tenant-a', 'fg-test-org-a', 'paypal', 'demo-account-a', 'demo-event-unverified',
        'demo-payment-a', 'PAYMENT.CAPTURE.COMPLETED', now(), repeat('b', 64), 'unverified'
      );
      RAISE EXCEPTION 'FAIL: unverified payment accepted';
    EXCEPTION WHEN check_violation THEN
      checks_passed := checks_passed + 1;
    END;

    INSERT INTO "fraudguard_reviewer_grants" (
      "id", "tenantId", "organisationId", "userId", "grantedByUserId", "reason", "expiresAt"
    ) VALUES (
      'fg-test-grant', 'fg-test-tenant-a', 'fg-test-org-a', 'demo-reviewer-a', 'demo-admin-a',
      'Synthetic constraint verification', now() + interval '1 hour'
    );
    BEGIN
      INSERT INTO "fraudguard_reviewer_grants" (
        "id", "tenantId", "organisationId", "userId", "grantedByUserId", "reason", "expiresAt"
      ) VALUES (
        'fg-test-duplicate-grant', 'fg-test-tenant-a', 'fg-test-org-a', 'demo-reviewer-a', 'demo-admin-a',
        'Synthetic duplicate verification', now() + interval '1 hour'
      );
      RAISE EXCEPTION 'FAIL: duplicate reviewer grant accepted';
    EXCEPTION WHEN unique_violation THEN
      checks_passed := checks_passed + 1;
    END;
    BEGIN
      INSERT INTO "fraudguard_reviewer_grants" (
        "id", "tenantId", "organisationId", "userId", "grantedByUserId", "reason", "expiresAt"
      ) VALUES (
        'fg-test-expired-grant', 'fg-test-tenant-a', 'fg-test-org-a', 'demo-reviewer-b', 'demo-admin-a',
        'Synthetic expiry verification', now() - interval '1 hour'
      );
      RAISE EXCEPTION 'FAIL: already-expired new grant accepted';
    EXCEPTION WHEN check_violation THEN
      checks_passed := checks_passed + 1;
    END;

    -- A fresh reviewer succeeds, while a second writer holding version 1 loses
    -- the compare-and-swap after the first decision changes the case to version 2.
    UPDATE "fraudguard_cases" SET "version" = 2, "status" = 'needs_information'
      WHERE "tenantId" = 'fg-test-tenant-a' AND "organisationId" = 'fg-test-org-a'
        AND "id" = 'fg-test-case' AND "version" = 1;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN RAISE EXCEPTION 'FAIL: first versioned review did not update one row'; END IF;
    UPDATE "fraudguard_cases" SET "version" = 2, "status" = 'closed'
      WHERE "tenantId" = 'fg-test-tenant-a' AND "organisationId" = 'fg-test-org-a'
        AND "id" = 'fg-test-case' AND "version" = 1;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 0 THEN RAISE EXCEPTION 'FAIL: stale review overwrote the first review'; END IF;
    checks_passed := checks_passed + 1;

    IF checks_passed <> 16 THEN
      RAISE EXCEPTION 'FAIL: expected 16 constraint checks, got %', checks_passed;
    END IF;
    -- Roll back every fixture operation while preserving PL/pgSQL variables.
    RAISE EXCEPTION USING ERRCODE = 'ZFG01', MESSAGE = 'rollback synthetic fixtures';
  EXCEPTION WHEN SQLSTATE 'ZFG01' THEN
    NULL;
  END;

  IF checks_passed <> 16 THEN
    RAISE EXCEPTION 'FAIL: incomplete FraudGuard checks';
  END IF;
  IF EXISTS (SELECT 1 FROM "fraudguard_cases" WHERE "id" LIKE 'fg-test-%')
    OR EXISTS (SELECT 1 FROM "fraudguard_case_events" WHERE "id" LIKE 'fg-test-%')
    OR EXISTS (SELECT 1 FROM "fraudguard_reviewer_grants" WHERE "id" LIKE 'fg-test-%')
    OR EXISTS (SELECT 1 FROM "fraudguard_payment_events" WHERE "id" LIKE 'fg-test-%') THEN
    RAISE EXCEPTION 'FAIL: synthetic fixture rollback incomplete';
  END IF;
  PERFORM set_config('fraudguard.test_result', '16 checks passed; fixtures rolled back', true);
END;
$fraudguard_test$;
