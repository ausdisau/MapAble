# MapAble Pay sandbox

This Next.js service lets MapAble test the handoff from a reconciled invoice to
participant review, NDIS handoff preparation, Stripe test Checkout and Xero
Demo Company accounting. It accepts synthetic invoices in Australian dollars.

## Deployment and database

- Build the dedicated Vercel project from `apps/abilitypay-sandbox` with Node 24,
  `npm ci` and `npm run build`. The API runs on the Node.js runtime in Sydney
  (`syd1`). Use a protected preview deployment.
- In a dedicated Neon project in Sydney, create `abilitypay_sandbox` and a
  password-authenticated `abilitypay_runtime` role. Apply
  [the schema](db/001_sandbox.sql) and [role grants](db/002_runtime_grants.sql)
  as the sandbox owner. Give the application the pooled URL for the runtime
  role, with the exact endpoint hostname and TLS verification.
- Set the preview variables from [.env.example](.env.example). Use three
  distinct, randomly generated bearer tokens and a base64-encoded PKCS #8
  Ed25519 private key. Retain a trusted copy of the associated public key.
  The preview uses its own database and role. Keep the enable flag unset in
  production.
- The optional Stripe variables must belong to a test environment. Use
  `stripe listen` in that environment to forward signed Checkout events to the
  local endpoint. A protected preview needs an intentional provider webhook
  route before it can receive callbacks directly. For Xero, use an OAuth
  access token scoped to the Demo Company plus its tenant ID, test contact ID
  and sales account code. Supply a current access token for each test session.
- For local PostgreSQL, use a fresh `abilitypay_sandbox` database and run the
  same role grants. Set `ABILITYPAY_LOCAL_DATABASE=true` and point the
  runtime URL and configured hostname to `127.0.0.1`. Run `npm run dev`.

## API

| Route | Who can call it | Result |
| --- | --- | --- |
| `GET /api/health` | Preview viewer | Sandbox database readiness |
| `POST /api/invoices` | Intake | Creates or retrieves an identical synthetic snapshot and its digest |
| `GET /api/invoices/:id` | Review or finance | Current invoice and operation statuses |
| `POST /api/invoices/:id/review` | Participant review | Records approval for the exact digest or a dispute |
| `POST /api/invoices/:id/handoff` | Finance | Prepares an authorised plan-manager or provider-claim handoff |
| `POST /api/invoices/:id/checkout` | Finance | Opens an optional Stripe test Checkout when the funding route allows it |
| `POST /api/invoices/:id/xero` | Finance | Creates an optional Xero Demo Company draft and verifies the response |
| `POST /api/stripe/webhook` | Stripe test webhook signing secret | Records a verified event for the matching test session |
| `GET /api/invoices/:id/audit` | Review or finance | Returns signed, ordered audit entries for the invoice |

Use the role token as `Authorization: Bearer <token>`. Intake takes a narrow
handoff shape. For example, MapAble Coordinate can use these fields from a
synthetic reconciled invoice fixture.

```json
{
  "sourceRef": "demo-invoice-202",
  "sourceVersion": 1,
  "funding": "ndis_plan_managed",
  "amountCents": 24670,
  "agreementRef": "demo-agreement-308",
  "evidenceRef": "demo-delivery-417"
}
```

The review body has `reviewRef` (a fresh `demo-` reference), `invoiceDigest`
(the digest from intake) and `decision` (`approve_for_processing` or
`dispute`). Send a positive decision only after reviewing the terms. The
sandbox role tokens are for synthetic tests. The production participant
journey continues to use the existing MapAble identity and authority checks.

## Payment and accounting state

- Private and self-managed fixtures may use test Checkout. Plan-managed and
  agency-managed fixtures prepare distinct handoffs for the responsible
  organisations. A handoff records preparation for human review.
- Each external operation has a durable reservation and a stable idempotency
  key. A definitive response produces a receipt. An ambiguous outcome
  requires manual reconciliation before any further action. A dispute blocks
  new dispatches and hides previously issued Checkout URLs in this API.
- Stripe confirmation requires a signed test event tied to the stored Checkout
  session, invoice and AUD amount. A Checkout return page is informational.
  Xero records a draft only after confirming the connected tenant is a Demo
  Company. The accounting and test-payment statuses remain independent.
- Each audit entry includes the previous signature for that invoice. To verify,
  remove `signature`, serialise the remaining fields with the sorted-key
  canonical JSON in [lib/domain.ts](lib/domain.ts) and verify against the
  trusted public key. The runtime database role has append access to the log.

## Verification

```sh
npm ci
npm test
npm run typecheck
npm run build
npm run test:database
```

The unit tests use Stripe and Xero protocol fixtures. The database suite
requires a migrated, disposable database with the runtime role and writes
synthetic test entries. It covers concurrent replays, exact-term approval,
disputes, handoff routing, ambiguous dispatches, signed webhooks and audit
verification.

[Stripe Checkout fulfilment](https://docs.stripe.com/checkout/fulfillment) ·
[Xero invoices](https://developer.xero.com/documentation/api/accounting/invoices)
