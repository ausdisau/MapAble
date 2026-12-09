# FraudGuard payment observations

## Current state and architecture

**In development:** these deterministic adapters are implemented and tested with
synthetic signed events. No live processor subscription or delivery is verified.
They authenticate minimal evidence for human review, then use the same transaction
for the observation and shared audit outbox. They have no payment execution authority.
The [subsystem architecture and rollout guidance](./README.md) describes the data
model, privacy and consent release requirements, reviewer permissions and failure
recovery. No AI model processes payment payloads.

## Participant impact and accessibility

Processor events cannot establish whether a participant received support. They must
not trigger a funding reduction, support interruption or finding of dishonesty.
Accessible participant responses and human review belong in the FraudGuard workspace;
they include uncertainty, more time and independent help. The non-payment fallback
is an accountable manual reconciliation. WCAG 2.2 AA and assistive-technology checks
remain part of the wider release acceptance, as described in the main README.

## Endpoints

These dedicated endpoints accept **sandbox evidence for human review**. They do not call the existing Stripe billing dispatcher, change invoices, block payouts, issue refunds or determine whether fraud occurred.

- `POST /api/fraudguard/webhooks/stripe`
- `POST /api/fraudguard/webhooks/paypal`

Both are off by default. Code and unit tests do not establish that provider accounts, webhook subscriptions or deployments are configured.

## Server configuration

Enable the global advisory mode and payment observation gate only in an isolated test deployment with an active FraudGuard workspace:

```dotenv
MAPABLE_FRAUDGUARD_MODE=advisory
MAPABLE_FRAUDGUARD_PAYMENT_OBSERVATION_ENABLED=true
MAPABLE_FRAUDGUARD_PAYMENTS_ENVIRONMENT=sandbox

MAPABLE_FRAUDGUARD_STRIPE_TENANT_ID=
MAPABLE_FRAUDGUARD_STRIPE_ORGANISATION_ID=
MAPABLE_FRAUDGUARD_STRIPE_ACCOUNT_ID=
MAPABLE_FRAUDGUARD_STRIPE_ACCOUNT_SCOPE=platform
MAPABLE_FRAUDGUARD_STRIPE_WEBHOOK_SECRET=

MAPABLE_FRAUDGUARD_PAYPAL_TENANT_ID=
MAPABLE_FRAUDGUARD_PAYPAL_ORGANISATION_ID=
MAPABLE_FRAUDGUARD_PAYPAL_MERCHANT_ID=
MAPABLE_FRAUDGUARD_PAYPAL_WEBHOOK_ID=
```

The binding is administrator-controlled server configuration. An event cannot choose a tenant or organisation using metadata, a query parameter, invoice reference, email or `custom_id`. The ingestion service additionally validates the active workspace before storing an observation. Configure one account/merchant binding per provider in this first slice. A shared provider account spanning multiple MapAble organisations requires an explicit server-side resource mapping before it is suitable for this binding.

Use a dedicated **Stripe test snapshot-event endpoint** with its own signing secret. The signature-only SDK verifier does not need a Stripe API key. `platform` rejects events containing a connected-account field. `connected` requires the signed event's `account` to equal the configured account. Events with `livemode: true` are rejected regardless of deployment environment. Thin events are not supported by this first adapter.

For PayPal, register the endpoint on the intended sandbox REST app and use its registered webhook ID and receiving merchant ID. Public Webhook Simulator messages using `WEBHOOK_ID` are deliberately rejected because they are not tied to that app's merchant. No PayPal OAuth credentials are required for self-verification. Only certificates from the exact sandbox PayPal certificate hosts/paths are fetched; redirects, unexpected MIME types, excessive body size and invalid certificate validity/algorithm are rejected.

Never use the production payment handler's signing-secret environment variable as an automatic fallback. No route can be switched to live mode through configuration in this implementation.

## Supported observations

| Provider | Events                                                                                   | Recorded meaning                                                                                             |
| -------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Stripe   | `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.processing` | Payment outcome at the time of the event                                                                     |
| Stripe   | `charge.dispute.created`                                                                 | A dispute exists; this is not a fraud finding                                                                |
| Stripe   | `charge.refunded`                                                                        | Cumulative amount refunded on that charge, **not** an additional loss or a new refund delta                  |
| PayPal   | `PAYMENT.CAPTURE.COMPLETED`, `.PENDING`, `.DECLINED`, `.DENIED`, `.REFUNDED`             | Capture/refund event amount; requires a signed `resource.payee.merchant_id` matching the configured merchant |
| PayPal   | `CUSTOMER.DISPUTE.CREATED`                                                               | Dispute amount; every signed disputed transaction must identify the configured seller merchant               |

PayPal notifications lacking the required merchant evidence are rejected. Supporting further resource versions or merchant-ambiguous refunds requires a trusted server-side mapping; the adapter does not guess. Checkout approval/completion is not treated as proof that a payment succeeded. Unsupported event types are acknowledged after verification and ignored.

PayPal decimal amounts use exact integer conversion for AUD, USD, EUR, GBP, NZD, CAD, SGD, HKD and CHF (two decimal places) and JPY (zero). Unsupported currency scales and extra precision fail closed. Stripe supplies integer minor units directly. None of these amounts is a measure of fraud prevented or money recovered.

## Receipt and privacy guarantees

The adapter emits only account/event/object identifiers, source, sandbox environment, server-bound tenant/organisation, event time/type, amount/currency/status, verification method and a SHA-256 body hash. Customer names, emails, bank details, arbitrary metadata and full provider payloads are not stored by this intake.

The ingestion boundary rechecks the server account/workspace binding, deduplicates the identity `(source, environment, accountId, externalEventId)` and commits its observation and outbox event together. Duplicate evidence is compared using normalized scope, object, type, timestamp, amount, currency and status. A harmless change in raw serialization does not create another observation, and the first delivery's body hash is retained. An event timestamp is evidence; it is not used to infer delivery order or overwrite payment state. Durable ingestion must succeed before returning HTTP 200. An ingestion failure returns a retryable response and does not claim success.

The Stripe SDK's five-minute delivery-signature tolerance is retained. PayPal signed transmission timestamps permit its three-day retry period with a one-day buffer and reject excessive future skew. Repeated valid deliveries are still deduplicated by event identity. This is distinct from deduplicating two different provider events about the same transaction.

## Verification

Run the focused payment suites alongside the ingestion service's database/idempotency tests:

```bash
pnpm exec vitest run tests/fraudguard/payments.test.ts tests/fraudguard/payment-webhooks.test.ts tests/fraudguard/payment-ingestion.test.ts
```

The suites use generated ephemeral RSA keys and synthetic Stripe events. They cover signature tampering/expiry, body limits, certificate URL injection, sandbox/account mismatches, tenant metadata spoofing, exact monetary conversion and failure before durable acknowledgement. The ingestion suite exercises the real service, outbox and retry code with a transactional database harness, including duplicate reserialization, rollback and retry exhaustion. It does not establish live Postgres behaviour. The tests do not send payments, refunds, disputes or webhook messages to external provider accounts. Real sandbox subscription delivery and provider certificate compatibility still require a separately recorded end-to-end check before enabling an environment.

## Provider references

- [Stripe webhook signatures and delivery behaviour](https://docs.stripe.com/webhooks)
- [Stripe Connect webhook account and mode behaviour](https://docs.stripe.com/connect/webhooks)
- [PayPal webhook signature verification and retry semantics](https://developer.paypal.com/api/rest/webhooks/rest/)
- [PayPal event names](https://developer.paypal.com/api/rest/webhooks/event-names/)

During implementation, the Stripe connector requested reconnection, so connected account configuration was not verified. The available PayPal connector exposes payment/invoice/dispute operations but no webhook configuration or sandbox-selection tooling; no personal transaction data was read to work around that limit.
