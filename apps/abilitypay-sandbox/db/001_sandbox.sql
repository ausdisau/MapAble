CREATE SCHEMA IF NOT EXISTS abilitypay;

CREATE TABLE IF NOT EXISTS abilitypay.environment (
  marker text PRIMARY KEY CHECK (marker = 'synthetic_sandbox_v1')
);

INSERT INTO abilitypay.environment (marker)
VALUES ('synthetic_sandbox_v1')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS abilitypay.invoice (
  id uuid PRIMARY KEY,
  source_ref text NOT NULL UNIQUE CHECK (source_ref ~ '^demo-[a-z0-9][a-z0-9-]{0,67}$'),
  source_version integer NOT NULL CHECK (source_version > 0),
  funding text NOT NULL CHECK (funding IN (
    'private_pay', 'ndis_self_managed', 'ndis_plan_managed', 'ndis_agency_managed'
  )),
  amount_cents integer NOT NULL CHECK (amount_cents BETWEEN 100 AND 1000000),
  agreement_ref text NOT NULL CHECK (agreement_ref ~ '^demo-[a-z0-9][a-z0-9-]{0,67}$'),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^demo-[a-z0-9][a-z0-9-]{0,67}$'),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  review text NOT NULL DEFAULT 'pending' CHECK (review IN ('pending', 'approved', 'disputed')),
  collection text NOT NULL DEFAULT 'pending' CHECK (collection IN ('pending', 'checkout_open', 'test_payment_confirmed', 'requires_review')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS abilitypay.review_receipt (
  ref text PRIMARY KEY CHECK (ref ~ '^demo-[a-z0-9][a-z0-9-]{0,67}$'),
  invoice_id uuid NOT NULL REFERENCES abilitypay.invoice(id),
  invoice_digest text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approve_for_processing', 'dispute')),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS abilitypay.operation (
  invoice_id uuid NOT NULL REFERENCES abilitypay.invoice(id),
  kind text NOT NULL CHECK (kind IN ('checkout', 'xero', 'handoff')),
  state text NOT NULL CHECK (state IN ('dispatching', 'confirmed', 'requires_reconciliation')),
  external_id text,
  receipt jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (invoice_id, kind),
  UNIQUE (kind, external_id),
  CHECK (state <> 'confirmed' OR receipt IS NOT NULL),
  CHECK (state <> 'confirmed' OR kind = 'handoff' OR external_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS abilitypay.stripe_event (
  event_id text PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES abilitypay.invoice(id),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS abilitypay.audit_event (
  invoice_id uuid NOT NULL REFERENCES abilitypay.invoice(id),
  sequence integer NOT NULL CHECK (sequence > 0),
  actor text NOT NULL,
  action text NOT NULL,
  details jsonb NOT NULL,
  event_time text NOT NULL,
  previous_signature text,
  signature text NOT NULL,
  PRIMARY KEY (invoice_id, sequence)
);
