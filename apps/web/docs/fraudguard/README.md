# MapAble FraudGuard: payment integrity and participant protection

## Current implementation and scope

**In development — implemented review-only first slice, with synthetic verification.**
FraudGuard is part of `ausdisau/MapAble/apps/web`. The initial base is
`4b8e848d8dae958e925cc46a158ac3485988ec53`; the delivery branch is
`codex/fraudguard-review-only-20261209`. This is an invoice-evidence and human-review
subsystem, not a production activation or a finding that a person has committed fraud.

The participant can check an invoice, explain what happened, ask for more time or
independent help, and see the recorded review. An explicitly authorised independent
reviewer can record a disposition. Staff must organise any follow-up: saving a case
does not send a message to a participant, advocate, regulator or payment processor.

`/fraudguard` uses the application's existing authentication. `/fraudguard/demo`
contains fictional UI examples, with temporary state in the browser and no network
writes. Demo examples are labelled and never substituted for unavailable real records.

The subsystem cannot release, refund or reject payments; change funding eligibility;
submit NDIS claims; cancel support; make a report to a regulator; rank providers; or
score a participant's honesty, disability or worthiness. Missing evidence, uncertainty,
AAC difficulty and silence are never treated as proof of fraud or permission to act.

## Architecture and data model

The route layer validates sessions, same-origin writes and strict JSON bodies. The
service derives invoice ownership, organisation and tenant from database records.
No client field can select the actor, tenant, organisation or policy decision.

The deterministic rule engine examines invoice arithmetic, linked evidence, existing
pricing-review indicators, disputes and sufficiently comparable service allocations.
It returns the observed facts, expected reconciliation, uncertainty and next step.
Invoice assessment currently supports **AUD only**, matching the billing schema's
integer-cent amounts. Findings display labelled AUD amounts and readable service
quantities using exact integer arithmetic. Other invoice currencies require a manual
billing check; this restriction is separate from sandbox payment-event observation.
It does not infer a price breach from a global NDIS cap. Applicable historical terms
need current official sources and a human assessment of funding type, agreement,
provider, region, time and unit. See the [NDIS pricing arrangements](https://www.ndis.gov.au/providers/pricing-and-payments/pricing/pricing-arrangements).

Repeated item codes, overlapping times and repeated claims against a single invoice
are not sufficient duplicate evidence. Split funding, multiple workers, credits,
amendments, refunds and unknown allocation bases are handled conservatively, with
incomplete coverage reported explicitly. An unflagged invoice is not a clearance.

Four additive Prisma models are defined in `prisma/fraudguard.prisma`:

| Model | Purpose |
| --- | --- |
| `FraudGuardCase` | Versioned assessment, minimal financial snapshot, rule version, input digest and review state |
| `FraudGuardCaseEvent` | Append-only participant responses and accountable review history |
| `FraudGuardReviewerGrant` | Explicit, expiring reviewer authority for one tenant and organisation |
| `FraudGuardPaymentEvent` | Minimal, verified sandbox payment observations with global provider-event identity |

The human review binds the complete assessment digest. Changed invoice amounts,
quantities, evidence, relevant allocations or financial actors require reassessment.
Compare-and-swap case versions prevent concurrent submissions from overwriting one
another. Serializable transactions retry bounded serialization/uniqueness races.

Case changes, the shared `AuditEvent`, and the shared `CloudEventOutbox` commit in the
same transaction. Payment observations and their outbox event also commit together.
Transport remains at least once; persistent identity makes repeat deliveries safe.
No background fraud scan or notification consumer is installed by this change.

## Permissions, privacy and security

Participants see only cases for invoices they currently own. Staff need an appropriate
existing organisation membership and an active tenant membership. Platform admin
status does not bypass this scope. Reviewer authority additionally requires an
unexpired, non-revoked `FraudGuardReviewerGrant`, issued by another user, for the exact
scope. A case creator, participant or recorded preparer/approver cannot review their
own financial work. The reviewer must explicitly declare no conflict. This prevents
recorded conflicts; operational checks must still identify undisclosed relationships.

There is no public reviewer-grant API. Before a pilot, the accountable owner must
verify competence and independence, assign a real reviewer with a finite expiry, and
record the reason through controlled administration. The application checks these
grants on every review. Grant rows alone cannot replace actual tenant memberships.

The new schema uses explicit tenant/organisation predicates and composite foreign
keys. It does **not** implement PostgreSQL row-level security or claim complete
database isolation from a privileged administrator. Append-only triggers prevent
ordinary changes to case events and payment receipts; they do not make the database
tamper-proof against its owner.

Snapshots exclude care notes, diagnoses, bank details and full processor payloads.
They retain financial fields and evidence references needed for reconciliation.
Payment observations retain event identity, amounts/status and a digest of the first
verified payload. The read DTO omits internal actor and cross-invoice identifiers.
Notes are optional, length-limited and displayed as text. The participant is told
that authorised billing staff can read their note. No language model is used.

Privacy and consent review, a retention schedule, lawful deletion/hold procedure,
reviewer operations and incident handling remain release requirements. Append-only
history must not become indefinite retention by default. A controlled retention
procedure must account for the SQL triggers and applicable record obligations.
Safeguarding incidents use the existing incident system and its applicable deadlines;
an invoice review must never delay an incident report.

## Stripe and PayPal boundaries

Dedicated endpoints are implemented at `/api/fraudguard/webhooks/stripe` and
`/api/fraudguard/webhooks/paypal`. They verify signatures before ingestion, bind
account and workspace on the server, accept sandbox/test events only, limit body
sizes and preserve minimal evidence. They do not call checkout, transfer, refund,
claim-submission or existing financial-state mutation handlers. See [payment setup
and signature verification](./payments.md).

Duplicate delivery is identified by processor, environment, account and event ID.
The first receipt is preserved. Benign reserialization with unchanged normalized
facts is accepted; conflicting immutable facts or scope are rejected. A signed
payment event proves a processor event, not that disability support was delivered.

Stripe connector access requested reauthentication during implementation. The
available PayPal connector cannot configure developer webhooks or select a sandbox;
its invoice and transaction tools were not used to read unrelated customer data.
No external webhook registration, credentials, payment, refund or claim was created.

## Configuration and database rollout

The defaults fail closed:

```dotenv
MAPABLE_FRAUDGUARD_MODE=off
MAPABLE_FRAUDGUARD_PAYMENT_OBSERVATION_ENABLED=false
```

Only `advisory` enables authenticated case APIs. There is no execution mode. A second
explicit flag plus sandbox bindings and signing configuration is necessary for
payment observation. The public demo has no connection to these APIs.

Read-only discovery found the existing Neon production database and canonical Prisma
schema differ materially. Therefore **do not run the full historical migration chain
or `prisma db push` against that production database** as part of this feature.

The additive migration was applied only to the new empty `fraudguard_sandbox` database
in the existing MapAble Pay Sandbox project. No production tables or existing payment
sandbox records were changed. This database contains only the four new tables; it is
not an authenticated full-MapAble deployment and does not contain the existing identity,
invoice, workspace or outbox tables required by the runtime service.

Before enabling a real pilot, reconcile the target schema and deployment repository;
verify the existing Core tables and workspace mappings; apply this additive migration
through the normal migration process; set up scoped reviewers; verify the notification
and support operating arrangements; and test authorised complete journeys. Credentials
must be supplied through secure environment management, never committed to this repo.

## Accessibility acceptance and participant impact

The interface uses labelled controls, semantic headings, visible keyboard focus,
large controls, text status labels and live status/error messages. Case selection
moves focus to its heading. Participants can choose partial agreement, uncertainty,
more time or independent help; no response option is preselected. Speech, time limits,
colour recognition and timed confirmation are not prerequisites.

WCAG 2.2 AA is the acceptance target, not a certification. Before participant use,
complete the critical journey with keyboard, screen reader, switch/AAC input,
200% text zoom and narrow screens. Confirm that review errors preserve entered text
and offer recovery. Automated tests alone cannot prove accessible operation.

Saving an independent-help response records the request; it does not contact an
advocate. A continuity plan needs a named responsible person, their authority and
a lawful funding route. FraudGuard does not promise unfunded replacement care.

## Tests and evidence

Use the checked-in lockfile and pnpm 10.12.1:

```bash
cd apps/web
pnpm install --frozen-lockfile --ignore-scripts
pnpm exec prisma generate
pnpm exec prisma validate
NODE_OPTIONS=--max-old-space-size=8192 pnpm type-check
pnpm exec vitest run tests/fraudguard tests/billing-idor.test.ts
ESLINT_CI_LIGHT=1 pnpm exec eslint lib/fraudguard app/api/fraudguard app/fraudguard components/fraudguard tests/fraudguard --ext .ts,.tsx --max-warnings 0
```

Prisma validation needs `DATABASE_URL` and `DIRECT_URL`; local syntax validation can
use non-secret localhost placeholders without making a connection. The CI workflow
uses its own disposable Postgres instance and never reads deployment secrets.

`tests/fraudguard/database-constraints.sql` checks the real database constraints inside
one rolled-back transaction. Its stale-version check is not a two-session concurrency
stress test. The HTTP, service, payment and UI tests use synthetic records and mocks;
the payment tests also verify real test signatures with generated keys. They do not
establish live processor delivery or end-to-end production readiness.

The root workflow `.github/workflows/fraudguard.yml` runs the relevant lint, type,
unit/integration and PostgreSQL checks. It sits at the monorepo root so GitHub can
discover it; historical workflows under `apps/web/.github` are not assumed to run.

## Failure recovery and rollback

A failed database transaction does not acknowledge a webhook as durably received.
Retries preserve event identity; conflicting events require a human reconciliation.
Unknown feature values disable the service. Missing workspaces, memberships or grants
deny access rather than falling back to a global scope. Stale cases return a conflict
and require refresh; changed financial evidence requires a new assessment.

Disable the two feature flags to stop new review writes and payment observations.
Revert the application change if necessary; retain the additive tables pending the
approved retention process. Do not drop history as an operational rollback shortcut.
No financial rollback is needed for a FraudGuard disposition because it executes no
financial commands. Other MapAble billing flows retain their own authority and gates.

## Risks and next actions

Jonathan is the product decision owner; a competent independent reviewer, privacy
owner and support-continuity owner must be appointed before a pilot. The next gate is
a reviewed pull request and isolated preview, followed by schema reconciliation and
a supervised test with authorised identities. Keep payment observation off until
actual sandbox subscriptions and secrets are configured and verified end to end.

Measure confirmed billing corrections, false positives, overturned findings, time to
review, legitimate payment delays, missed issues in sampled unflagged invoices and
participant burden. Money withheld is not money saved; this slice does not calculate
fraud savings. Production controls for throughput, retention and staffed escalation
need operational validation. The working name FraudGuard also needs a branding check
before public launch because it is already used by another security service.
