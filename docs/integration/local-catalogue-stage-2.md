# MapAble Local catalogue — stage 2

## Current state and scope

**Claim status: implemented in an isolated draft change; production activation is not approved.**

This stage extends the Local integration in [PR #54](https://github.com/ausdisau/MapAble/pull/54), based on commit `363211da28e6d046b32841565c9e4742ea7eb34b`. The draft change targets `codex/local-core-integration-20261209`, because PR #54 has not been merged. The [stage 1 integration document](./local-core-stage-1.md) remains the record of the pilot baseline.

The new persistent mode replaces the pilot's deployment-environment allowlist with revocable provider permission for an immutable public revision, followed by a separate operator decision. Search applies locality, publication, current evidence and every mandatory feature in PostgreSQL before pagination. Care continues to own private participant drafts. The provider console manages publication of existing Core service offerings; it does not create another service directory owner.

The approved implementation scope includes draft repository changes, migration files and disposable synthetic database verification. It does not include production migration, real provider publication, main-branch merge, deployment, DNS changes or enabling production flags. AccessiBooks/Replit integration is a separate application task; neither its database nor its media/account records are migration targets for this change.

Human review and explicit provider permission are required before public visibility. Deterministic validation, consent checks, authority checks and the audit transaction remain outside AI. Manual locality entry, a native-control editor and a list provide the non-AI fallback. Saving a Care draft does not send an enquiry, notify a provider, reserve capacity, assign a worker, create a booking, initiate payment or share an accessibility profile.

## Architecture, ownership and persisted state

| Owner/model                                                                 | Responsibility                                                                                                                                   |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Existing `Organisation`, `OrganisationMember`, `User`, `UserRoleAssignment` | Core identity, organisation membership and role authority; Local rechecks authoritative rows.                                                    |
| Existing `ProviderServiceOffering`                                          | The source service and its active/deleted state. Existing Core services remain the owner of creating these offerings.                            |
| `LocalCatalogueEntry`                                                       | Per-offering lifecycle, optimistic version and the currently approved publication decision.                                                      |
| `LocalCatalogueDraft`                                                       | Private, partially complete provider content with its own version. Saving does not change the public revision.                                   |
| `LocalOfferingRevision`                                                     | Immutable submitted public content, source timestamp, normalisation/projection versions and canonical content hash.                              |
| `LocalPublicationGrant`                                                     | Provider authority receipt, exact content hash, channel/purpose/field-set scope, finite term and monotonic revocation.                           |
| `LocalPublicationDecision`                                                  | Immutable operator approval, rejection or request for changes, authority receipt, policy version and finite approval term.                       |
| `LocalCoverage`                                                             | Declared suburb/state and one delivery setting or site, with dates, expiry, revocation and dispute state.                                        |
| `LocalFeatureAssertion`                                                     | One access or communication fact for one coverage, with dates and provider-declared or evidence-reviewed basis.                                  |
| Existing `ProviderCapabilityEvidence`                                       | Canonical source evidence. A new database-maintained version changes on every update. Local does not copy private documents into public results. |
| `LocalCatalogueCommandReceipt`, existing `AuditEvent`                       | Atomic command replay and audit records for catalogue management.                                                                                |
| Existing `CareRequest`                                                      | Participant-owned private draft and its historical reviewed Local snapshot. No new request, booking or payment table.                            |

The Prisma migration adds eight tables and six enums. Composite foreign keys bind organisation, offering, revision, grant, decision and coverage identities, preventing cross-organisation joins. Custom SQL enforces immutability and monotonic revocation/version transitions beyond what Prisma models can express.

## Security: permission, review and withdrawal

The provider must have the actual `provider_admin` membership for the selected organisation. A broad global provider role is insufficient. The command locks and rereads the organisation, user and membership before changing publication state; replays also require current catalogue authority. A participant or reviewer identifier supplied by a browser never establishes the actor.

The provider can save incomplete private work, preview the exact public content and explicitly authorise its publication for a finite term. Submission freezes the revision and its coverage/assertions, records the preview hash and creates a purpose-specific grant. It does not make the listing public. Operator approval is a separate command over the exact revision and grant; an operator cannot manufacture provider permission. Separate scoped authorities and records are enforced, but this implementation does not require the provider and operator to be different human identities.

Operators require Core's `mapable_admin` role and the narrow catalogue review/suspension capability. When Core break-glass policy is enforced, Local additionally requires an active scope for the exact organisation and an allowed write/safety purpose. Core's current break-glass store and rate limiter are process-local. Durable, shared operational enforcement remains an explicit production gate; this change does not present those existing stores as distributed infrastructure.

Withdrawal revokes live grants and changes the entry version in the same audited transaction; publication after withdrawal requires new provider permission. Suspension removes public eligibility while retaining history and an otherwise unrevoked grant. The API can approve a suspended revision again under that still-valid grant after the current authority, evidence and publication checks. Draft editing, review status, permission validity and current public visibility are separate states in the UI; an old published revision can coexist with private edits awaiting review.

History rows cannot be silently rewritten or deleted. Coverage or assertions cannot be inserted after a grant has sealed the revision. Evidence review receipts may be filled once before an approval and bind the exact source version, service, geography, feature, coverage, purpose and reviewer. They cannot later be replaced to make old content appear newly reviewed.

## Geography, mandatory filters and pagination

Persistent search uses provider-declared coverage. It requires a town or suburb; state, service type and delivery mode may refine it. A state-specific query requires an explicit matching state declaration. Office proximity does not establish home-service coverage, and remote delivery does not silently become national coverage.

`AT_PARTICIPANT`, `AT_PROVIDER`, `REMOTE` and `UNSPECIFIED` distinguish delivery settings. All requested access and communication features must be current positive assertions in the **same coverage**. A step-free site and an AAC-capable different site cannot be combined to claim a match. Unknown terms remain mandatory and can therefore return no match; neither the query nor the UI silently drops them.

The SQL starts with indexed locality candidates and applies eligibility before its result limit. It has no 500-candidate fetch or global catalogue prefetch. C-collation ordering by offering ID provides a deterministic keyset boundary. Pages contain at most 50 results and use one look-ahead eligible result to decide whether there is another page. The public result identifies one complete matched coverage and whether other qualifying coverage exists.

Cursors bind normalised query criteria, policy version, last offering ID and expiry using a purpose-separated HMAC key. They are live-pagination cursors, not a frozen result snapshot: withdrawal or expiry may remove rows between pages, and a new search is required to see newly inserted rows before the cursor. Mandatory filters are reapplied on every page. Invalid, expired, wrong-purpose or query-mismatched tokens fail before the database query.

This implementation covers indexed declared localities. PostGIS point/radius/polygon search is not implemented, and no radius or routing claim is inferred from the locality index. A future geometry extension must retain declared service-area semantics and the same mandatory-feature/publication checks. Dataset and concurrent-query benchmarks are release evidence, separate from the absence of the pilot's hard cap.

### Measured scale and remaining capacity gate

The manual `scripts/ci/benchmark-local-catalogue.ts` script measured the real query service, including the PostgreSQL round trip, DTO validation and token signing. It uses a fresh synthetic database, an explicit 15-second statement timeout, required step-free access plus AAC, and independently computed expected result IDs. It does not measure HTTP/network overhead, browser rendering, cold starts or Neon performance. The table compares query-service measurements with the proposed 750ms budget; the end-to-end HTTP target remains unverified.

| Synthetic offerings | Locality distribution               |    Serial p50 / p95 | 20 concurrent p50 / p95 | Proposed 750ms p95 service target |
| ------------------: | ----------------------------------- | ------------------: | ----------------------: | --------------------------------- |
|              10,000 | 100 localities; 20% in searched hub |      58.6 / 106.9ms |         154.3 / 190.8ms | Met                               |
|              10,000 | All in searched locality            |     182.2 / 307.4ms |         552.1 / 626.6ms | Met                               |
|             100,000 | 100 localities; 20% in searched hub |     445.5 / 489.3ms |     1,744.4 / 1,898.0ms | Not met                           |
|             100,000 | All in searched locality            | 1,756.7 / 2,144.8ms |     5,656.2 / 6,114.2ms | Not met                           |

Each case used 20 measured serial requests and 60 measured requests at concurrency 20, after six serial and six 20-request warm-up waves. Every query returned the expected 50 IDs with unknown availability; measured and warm-up errors were zero. The host exposed nine logical CPUs, PostgreSQL 16.16, Node 24.24.0, 128MB shared buffers, 4MB work_mem and normal durability settings. Its JIT engine was unavailable despite the setting being on. These are synthetic observations on a shared local host, not a production capacity guarantee or a diagnosis of the separate Neon timeout.

Moving public feature projection after the fully eligible page reduced one paired 10,000-offering preflight from 2,000 feature aggregations to 51, and SQL execution from 111.4ms to 53.4ms. The 100,000-offering spread plan still checked 20,000 locality candidates through publication lineage and scoped assertions before finding 1,176 eligible offerings. The 100,000-offering target remains unmet. A future measured optimisation should examine locality plus offering-order indexes and early stopping after fully validated eligible rows; it must never introduce a pre-filter candidate cap, stale publication cache or relaxed required features.

## Evidence expiry and honest labels

Coverage and positive feature claims must have finite dates and expire within 90 elapsed days of the actual declaration. Publication permission has a maximum of 365 elapsed days. Approval cannot outlive the grant. These are conservative implementation policy limits, not a statement of legal validity or a guarantee of service safety.

A reviewed assertion also requires a finite, current canonical evidence source, an accepted `verified` status, explicit permission for `mapable_local_public_catalogue`, the exact reviewed source version, and its scope review receipt. Any source update increments the database-managed version even if a caller tries to set a different number. A changed source needs fresh review. Missing expiry, PostgreSQL infinity, revocation, dispute, incompatible purpose or changed scope cannot satisfy a required feature.

Eligibility is evaluated using database statement time. Expiry correctness does not depend on a cron job running: an expired required fact stops matching at read time, including a fresh check after a Care command waits for locks. This stage does not add renewal notifications or an evidence collection service. Those can later help providers renew facts but cannot extend their validity automatically.

The public DTO distinguishes `provider_declared` from `evidence_reviewed` and current, unknown, expired, revoked or disputed feature states. It excludes private evidence files, authority receipts, provider contacts, reviewer identities and participant data. Availability is always `unknown`; the user-facing action remains review/save a private Care draft. No availability integration has been connected or implied.

## Private Care review and concurrency

The v2 review token binds the immutable revision/hash, publication and grant versions, selected coverage, required criteria and an evidence digest. Its signed base64url payload is readable, not encrypted; it contains public source references and keyed fingerprints, not private evidence, support text or participant identity. A cookie session still identifies the participant. Keys are server-only, purpose-separated and rotated by key ID; cursor and review tokens last 15 minutes.

The private save accepts no participant override, recipient, status, assignment, booking, funding or disclosure flag. It rereads the participant's role and locks the organisation, user/roles, source offering, catalogue entry, grant, selected coverage, assertions and canonical evidence in a consistent order. A fresh SQL statement after those waits checks eligibility and time. A withdrawal that commits first makes the waiting new save fail; if the save commits first, it remains a valid historical private draft after withdrawal.

The idempotency identity remains the existing actor/key-derived Care request ID. The v2 request hash binds normalised criteria, immutable source facts and participant text, while excluding a refreshed token's signature and timestamps. While the Local save endpoint is enabled, identical retries return the owned successful private draft, including after source/token expiry; changed input under the same key conflicts. A unique-key race is resolved by reading the owned result after rollback. A request that has progressed beyond a private draft returns `409 REQUEST_ALREADY_PROGRESSING` with its existing Care reference rather than creating a second draft. Existing owner retrieval remains available when Local saving is disabled.

The existing Care creation owner writes the private draft and audit event atomically, with no assigned organisation or booking and `shareAccessibility=false`. Existing cross-subsystem Local visibility guards remain in force. Owner retrieval accepts v1 and v2 snapshots and remains available when Local discovery/saving is disabled. A provider publication console does not gain access to those Care records.

## Accessible management and participant experience

Provider management is at `/provider/local-catalogue`; operator review is at `/admin/local-catalogue`. Organisation/offering lists are bounded and paginated. The editor supports partial server drafts, one selected coverage/feature editor at a time, exact public preview, separate permission confirmation, review outcomes, withdrawal and suspension. Optimistic conflicts retain entered content and ask for a fresh review. Withdrawal does not discard unsaved editing text.

Existing Core offering creation remains a prerequisite: Core has an API for it, but this stage does not add a separate creation screen. An inherited Core service-type value longer than the Local public-label contract becomes an incomplete initial private label requiring provider correction; the Core record is retained and no truncated label is implicitly published.

The participant list preserves required filters across paging and recoverable errors. Review-token refresh retains the support narrative and retry identity. Native labelled inputs, buttons and checkboxes support keyboard use; status/error summaries receive appropriate focus and text announcements. Product controls target 44px, and the real browser gate checks 320px reflow as well as axe and the complete role handoff.

WCAG 2.2 AA is the target. Automated tests are partial evidence. Screen-reader, switch and AAC task testing with people who use those methods remains required before production activation. A map, geolocation permission, voice or AI is never necessary to complete this journey.

## Configuration and migration

| Setting                             | Safe default      | Meaning                                                                                           |
| ----------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------- |
| `MAPABLE_LOCAL_ENABLED`             | `false`           | Local page/search entry.                                                                          |
| `MAPABLE_LOCAL_REQUESTS_ENABLED`    | `false`           | New private Care saves, also dependent on Local being enabled.                                    |
| `MAPABLE_LOCAL_CATALOGUE_MODE`      | `pilot_allowlist` | Explicit choice between legacy pilot and persistent mode. Malformed mode fails closed.            |
| `MAPABLE_LOCAL_MANAGEMENT_ENABLED`  | `false`           | Provider/reviewer management, separately controlled from public discovery.                        |
| `MAPABLE_LOCAL_PUBLIC_OFFERING_IDS` | empty             | Pilot-only list, still capped at 500. It is not imported as permission.                           |
| `MAPABLE_LOCAL_TOKEN_KEYS`          | empty object      | Server-only key ID to canonical base64 key, 32–64 decoded bytes, up to five active/retained keys. |
| `MAPABLE_LOCAL_TOKEN_ACTIVE_KEY_ID` | empty             | Key used for new persistent tokens. A valid configured key is required.                           |

Do not set the synthetic workflow key in a real environment. Keep old keys available for at least the live token window during rotation; removing one invalidates its outstanding cursors/reviews. The existing exact configured `NEXTAUTH_URL` origin and session checks still apply. Management and search responses are private/no-store as appropriate; no browser support narrative is persisted in local storage.

The catalogue migration is `20261214000000_local_catalogue_stage2`. It creates empty publication tables and adds the evidence version; it does not backfill provider consent, manufacture review receipts or publish pilot entries. PostgreSQL functions/triggers and the C-collation index are checked separately because a Prisma model alone cannot describe their full semantics.

The real browser journey also exposed an inherited migration-history omission: Prisma already declares `CareShift.careBookingId`, but a database created from the historical migrations lacks that column, causing the existing Care detail reader to fail. A separate additive repair, `20261214000100_care_shift_booking_relation`, conditionally adds the nullable column, index and existing-model foreign key. It preserves `SET NULL`/`CASCADE` semantics, makes no schema-model or historical migration edits, and is a no-op on a database already matching the canonical model. The invariant gate checks this relation explicitly.

Before an approved production migration: verify backup/restore and rollback rehearsals, assess locks on the real schema, use the correct non-pooler migration connection, and apply the migration through the normal reviewed release process. Populate provider drafts through authorised Core-backed workflows. Enable management and public discovery only after the relevant release gates and explicit approval.

Rollback starts by disabling new Local search/saves/management. Preserve Care drafts and immutable publication/audit history. Do not drop the added tables or downgrade the schema as an automatic application rollback. Returning to pilot mode would require a separately approved, still-valid publication list; it is not an automatic fallback for persistent-mode errors.

## Verification and remaining release gates

The change adds synthetic unit, component, real PostgreSQL, concurrency and browser tests. The repository workflows retain migration-history and migrate-from-zero checks and add a verified-base-to-delta upgrade rehearsal plus a dedicated catalogue accessibility journey. The upgrade gate rejects missing/unrelated base commits and modified historical migrations; Prisma drift is checked with an unsuppressed nonzero exit status.

Local evidence recorded during implementation:

| Check                               | Observed result                                                                                                                                                                                                                                                                                             |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prisma validation/client generation | Passed with the repository's Prisma 6.19.2.                                                                                                                                                                                                                                                                 |
| TypeScript                          | Full application tsc --noEmit passed after the final scanner, test-typing and inherited-label fixes; focused publication/query/helper checks also passed. Final exact-head CI remains authoritative.                                                                                                        |
| Local regression/unit tests         | 342 Local tests plus two security-scanner regressions passed (344 total), including 39 v2 Care tests. The separate 24 real database tests are opt-in and are not counted as passes in this unit run.                                                                                                        |
| Real PostgreSQL 16.16 integration   | 24 tests passed: 17 query, four publication/lifecycle/inventory and three independent-client Care concurrency tests.                                                                                                                                                                                        |
| Beyond-pilot correctness            | 1,003 synthetic offerings, including a required-feature match beyond 1,001 nonmatches and complete eligible pagination.                                                                                                                                                                                     |
| Migration from zero                 | Complete repository history passed on a fresh disposable PostgreSQL database.                                                                                                                                                                                                                               |
| Base-to-delta upgrade               | PR54 schema through both added migrations passed; Prisma reported no difference. Custom index/check/trigger and CareShift relation invariants passed before and after. Hosted migration checks passed at 7f0b211.                                                                                           |
| Synthetic Neon                      | PR54 canonical schema and Stage2 migration applied to a new isolated Sydney PostgreSQL 16 test project. All custom catalogue invariants, the evidence-version probe and the existing Care relation checks passed; synthetic probes rolled back. This was not an AccessiBooks or production branch.          |
| Neon search timing                  | An initial synthetic query exceeded the connector timeout. Its rolled-back fixtures were absent afterwards. The separate eight-offering execution check and additional relation-repair execution were blocked by automatic approval review pending exact-target permission. No performance pass is claimed. |
| Browser/performance                 | The complete five-test catalogue journey passed locally and in hosted production-build CI at 7f0b211. The scale measurements above passed correctness but retain the 100,000-offering capacity gate. Final exact-head results are recorded in the PR.                                                       |

No production readiness, capacity, accessibility conformance, provider availability or media/source parity claim follows from these synthetic checks. Remaining gates include exact-head hosted CI/build/browser results, representative database/API load evidence, distributed operator controls, manual assistive-technology acceptance, production migration/rollback review and explicit activation approval. The branch-specific Vercel Git configuration disables deployment for this draft branch; it does not authorise any deployment through another path.
