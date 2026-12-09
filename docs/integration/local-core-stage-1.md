# Local integration with MapAble Core — stage 1

## Status and scope

**Claim status:** Implemented, not independently verified.

Implemented on the integration branch, not independently verified in production. Both Local capabilities default off. This stage delivers public discovery of explicitly approved service offerings, participant review and an idempotent private Care draft. It also restores root web CI and reconciles the five public-discovery handoff files from canonical PR #50.

The initial participant journey is **Core → Local search → review a service and support details → save a private Care draft → reopen it in Care**. It does not send an enquiry, assign a supplier or worker, reserve capacity, create an agreement, notify a provider, submit a claim or initiate payment. Neighbourhood's contracting and allocation work remains a separate gated stage.

Deterministic validation and consent checks remain outside AI. Human review is required before a draft can become a shared request or commitment in a later stage. The accessible list provides a non-AI fallback, and the audit entry records the current private save.

## Current state and source reconciliation

The integration base is canonical MapAble main at 4b8e848d8dae958e925cc46a158ac3485988ec53. Standalone main was refreshed at eb041a9fc9421d1e9cfc105e239bd58f7440016c. The exact source ledger is [source-parity.json](./source-parity.json).

This is selective reconciliation, not complete parity between the two repositories. The canonical mobile authorization endpoints, token implementation and user lookup are preserved. Database schema, existing mobile workflows, production environment and deployment aliases are unchanged.

Restoring the dependency gate exposed inherited advisories and expired exceptions. A separate maintenance commit patches the web dependency graph while retaining React 18, Next 15, Prisma 6 and pnpm 10.12.1. The one parent-scoped major dependency override has an isolated Prisma compatibility experiment. Exact versions, advisory evidence and compatibility limits are recorded in [dependency-remediation-2026-12-09.md](./dependency-remediation-2026-12-09.md). No audit exception is renewed to make the check pass.

PR #50 source 0df1de3c8a55e0995349aa9f9c990d5bf7cabdd0 contributes Care/Employment links into filtered discovery, visible filters, empty-state recovery and honest demo-directory labels. A regression correction also clears location state when users clear all filters. The original PR is not merged or closed by this work.

## Architecture and ownership

| Area                           | Owner and implementation                                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Public catalogue projection    | lib/local/discovery-service.ts reads approved ProviderServiceOffering rows and minimum organisation fields.                       |
| Validation and public response | lib/local/contracts.ts supplies strict query/result schemas and normalized requirement criteria.                                  |
| Web entry and navigation       | /local and the gated Core card; the page calls /api/local/search.                                                                 |
| Private draft command          | lib/care/local-request-service.ts calls the existing createCareRequest owner inside a transaction.                                |
| Persisted state                | Existing CareRequest, its existing intakeMetadata, and AuditEvent. No parallel booking or request table.                          |
| Draft retrieval                | /care/requests/[careRequestId] queries by both ID and authenticated participant ID; newest drafts are linked from /care/bookings. |
| Release checks                 | Repository-root web workflows documented in [web-ci.md](../web-ci.md).                                                            |

The private command writes a draft and audit entry atomically. There is no downstream action to dispatch for this private save, so this slice does not depend on the currently incomplete external outbox delivery path. Later send/reserve/pay commands must use the agreed durable event boundary before activation.

## Public discovery contract

GET /api/local/search accepts a required suburb, optional state/serviceType, repeated accessFeatures and communicationCapabilities, a bounded limit and a cursor. Unknown or repeated scalar parameters are rejected.

Results contain the offering and organisation identities, public title/description, declared service coverage and capabilities, source provenance, last update time, and declared/unknown/expired evidence status. Availability is always explicitly unknown. No registration, eligibility, live capacity or suitability guarantee is inferred.

The catalogue lacks a connected public-publication field. This stage therefore requires an explicit operator-approved list of offering IDs. Verification or active status alone does not constitute publication approval. The allowlist has a maximum of 500, allowing complete mandatory filtering before pagination without an unbounded catalogue scan. Broader rollout needs a persistent publication/approval model and scalable locality queries.

Only active, undeleted offerings from active verified care-provider organisations are considered. The projection excludes private evidence documents, contacts and participant records. Locality is exact normalized provider-declared coverage; a neighbouring office does not imply home-support coverage. A state-specific search requires an explicit state in the coverage declaration. Every requested access and communication feature must match; expired declarations cannot satisfy required features.

## Security, privacy and participant control

POST /api/local/requests is a same-origin, JSON, cookie-session browser command. It rejects bearer credentials in this slice and derives the actor from the authenticated session. It accepts participant self-service only, including a participant role assigned alongside another primary role. Delegated and native marketplace actions remain gated until their authority/scopes are reconciled.

The browser Origin must exactly match the validated server-side NEXTAUTH_URL.
HTTPS is required except for explicitly configured loopback HTTP development/test
origins. Missing or malformed origin configuration fails closed before session or
database work. Next can construct request.url from an internal listener address,
so that value and request-supplied Host/Forwarded headers do not establish the
trusted browser origin. This follows the configured-target-origin approach in
the [OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html#identifying-the-target-origin).

The strict body requires a selected offering and its reviewed update timestamp, locality, normalized searchCriteria, request type, title, description, explicit review and a UUID idempotency key. It does not accept a participant ID, delegate ID, provider assignment, status, booking, funding or disclosure flags.

The domain command revalidates publication, activity, locality, requested service and all required access/communication features within the transaction. A source revision change returns a recoverable conflict. Search criteria are privately retained in intakeMetadata, included in the command hash and shown during review and later retrieval. They do not set shareAccessibility or send an existing accessibility profile.

Idempotency uses the existing CareRequest primary-key constraint with a server-derived identity scoped to actor and key. A request hash binds the normalized payload. Identical retries replay the owned draft; changed input under the same key is rejected. A unique-key race is read after the failed transaction rolls back. An already progressed request produces a link to that existing request rather than another draft. Browser payload/key mappings are held in memory and retained across back-navigation, sign-in and retry; no support narrative is stored in localStorage.

The shared createCareRequest helper now requires explicit sharing confirmation and active consent whenever shareAccessibility is true. The broader exact-purpose authority/consent reconciliation is still required for later recipient disclosures.

Saved drafts remain readable when discovery or saving is switched off. The read page scopes the database query to the authenticated participant, and only describes a draft as an unsent private Local draft when the source/version and unassigned/unbooked state support that statement. Existing authorised staff access remains; the UI does not claim that only the participant can access all Care records.

Existing provider detail, matching-review, Care/Transport state and booking-graph
read paths also enforce the Care visibility boundary for Local-origin records.
The Local marker is protected regardless of its metadata version. Provider accept
and decline routes apply that authority before mutation; the domain command also
rejects provider acceptance or decline of an unassigned Local request, including
calls by an owner or administrator. An authorised sharing/handoff step must exist
before those provider transitions can apply. These corrections protect the new
Local records across the identified existing readers and commands. Broader
non-Local coordinator and legacy authority reconciliation remains a separate Core
work item; this is not a claim that all platform access paths have been audited.

## Accessibility acceptance

The initial Local journey is list-first. It uses manual locality input, labeled controls, a keyboard-operable review step, clear status/error text, retained draft text during recoverable failures, and explicit unknown availability. Location permission, a map, speech input and AI are not prerequisites.

WCAG 2.2 AA is the delivery target. Automated component and browser gates provide partial evidence; they do not establish conformance or replace task testing with screen-reader, switch and AAC users. The public discovery and authenticated accessibility workflows use synthetic fixtures.

## Configuration and rollout

| Setting                           | Default | Effect                                                                                              |
| --------------------------------- | ------- | --------------------------------------------------------------------------------------------------- |
| MAPABLE_LOCAL_ENABLED             | false   | Controls the Core card, /local page and public search.                                              |
| MAPABLE_LOCAL_REQUESTS_ENABLED    | false   | Enables private draft saving only when Local itself is enabled.                                     |
| MAPABLE_LOCAL_PUBLIC_OFFERING_IDS | empty   | Comma-separated approved offering IDs; malformed/oversized/empty lists expose no catalogue records. |

Use a preview with approved synthetic catalogue entries first. Enabling public discovery requires publication permission for each listed entry and checked service coverage/evidence. Saving requires authenticated participant isolation and retrieval checks. Changing the flags is an operational action separate from this code change; no production environment values are changed here.

If discovery or saving fails, return a truthful recoverable error. Do not substitute demo rows or mark a draft as sent. Disabling new saves preserves previously saved Care records. Rollback is application-only because this slice adds no database migration; preserve existing drafts and audit entries.

## Verification and remaining gates

Local verification completed for the integration and follow-up repairs:

| Check                                                                  | Result                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Full web TypeScript check                                              | Passed on the patched dependency graph.                                                                                                                                                                                                                      |
| Full application Vitest suite                                          | 1,978 tests passed across 356 files, including all 180 Local tests in 12 files. Two optional Billing database tests in one file were skipped because no local PostgreSQL was used. The full run includes the origin and cross-subsystem privacy corrections. |
| Isolated Git-fixture tests for restored gates                          | 17 tests passed.                                                                                                                                                                                                                                             |
| Full application ESLint and changed test/seed files                    | Passed with zero warnings on the patched graph.                                                                                                                                                                                                              |
| Existing formatting check                                              | Passed, including the inherited workflow formatting repair.                                                                                                                                                                                                  |
| Prisma dependency compatibility                                        | Three native tests passed, including a temporary SQLite migration.                                                                                                                                                                                           |
| Production dependency policy                                           | Zero high/critical records and zero exceptions; three moderate and four low records remain visible.                                                                                                                                                          |
| Package boundaries, secret patterns, route auth and public-field scans | Passed; the route/public-surface checks include Local.                                                                                                                                                                                                       |
| Technical document validation                                          | Passed.                                                                                                                                                                                                                                                      |

The dependency-repair commit, 77086e2a27b8cd4cca27764ff0fa2cc198af19ad, passed hosted web CI (including the production build), security, repository boundaries, migration integrity/schema checks and migration from an empty PostgreSQL database. Its 78 existing browser accessibility tests passed; the added Local journey exposed an internal-listener/browser-origin mismatch before saving. The configured-origin correction and additional cross-subsystem privacy assertions are included in this revision. Exact-commit execution evidence for the final browser journey is recorded in [PR #54](https://github.com/ausdisau/MapAble/pull/54). These checks do not establish production deployment or assistive-technology user acceptance.

Focused tests cover public-projection privacy, exact geography, all-required criteria before pagination, expiry, source revalidation, flags, route input/error handling, same-origin session binding, actor isolation, changed-payload retries, unique-key recovery, audit rollback, disclosure confirmation, keyboard/review/retry UI and own-draft retrieval. Unit transaction tests exercise a controlled database double. The browser acceptance gate additionally runs real search, save, replay, concurrent-save, conflict and retrieval requests against a guarded synthetic PostgreSQL fixture, without route interception or a mocked command.

The restored root workflows include type checking, unit/integration tests, package/domain boundaries, migration history and migration-from-zero, production build, accessibility and security/dependency checks. Definitions and passing focused tests do not establish that the full release gate has passed. See the pull request's exact-head results for current execution evidence.

No local PostgreSQL runtime is available in this environment. No production database is used for verification. The hosted jobs supply disposable PostgreSQL. Full workflow results, the real database concurrency scenario, browser acceptance and live-user task testing must be recorded before enabling production transactions.

## Next integration stage

Reconcile Core authority representations and Organisation/Tenant mapping; harden native one-time code exchange and durable outbox delivery; then adopt the reviewed parts of openings PR #765 and allocation PR #774. Those PRs require booking ownership, participant permissions, required-credential enforcement and real concurrency tests before participant-directed support commitments.

Neighbourhood should own engagement drafts and negotiation state while Care retains CareRequest and accepted arrangements. Add immutable agreement revisions and bilateral acceptance, then connect specific delivery evidence to the existing Billing owner. Keep payment, accounting publication and independent-worker activation separately gated. Verify current official NDIS and other operating obligations for the chosen model before activation; this code is not proof of registration or funding approval.
