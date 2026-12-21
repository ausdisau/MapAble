# Accessible Property Intelligence • review build

Run from apps/web with the repository's generated Prisma client and tsx. Apply setup.sql once in an empty isolated Neon database with pgvector available. It starts in synthetic mode. Do not apply twice or expose a database owner credential to the worker.

Grant USAGE on housing_index to dedicated logins. Give the worker SELECT on settings and EXECUTE on observe only. Give each reviewer an individual login with SELECT on current_review and EXECUTE on decide only. Use direct TLS connections with sslmode=verify-full and verify session_user before reviewing. Readers may only select confirmed. Keep database URLs in the process secret store.

## Run

Set PROPERTY_DATABASE_URL and PROPERTY_MODE=synthetic. Run these commands separately.

```sh
pnpm exec vitest run lib/housing/pipeline.test.ts
pnpm exec tsx scripts/housing/watch.ts
pnpm exec tsx scripts/housing/watch.ts --watch
pnpm exec tsx scripts/housing/review.ts queue entry,bath
```

Watch waits six hours after each pass. Use a single supervised process or schedule the one-shot command. Monitor processed, failures and discoveries. Missing areas are skipped, so compare distinct fresh LGA codes with lib/social/districts.ts. No scheduler is installed. Synthetic mode generates one fixture per district without network discovery.

## Human review

Set PROPERTY_REVIEW_DATABASE_URL separately. The queue lists up to 100 pending or expired reviews. Optional feature names order by Euclidean distance on pairs of reported and barrier flags for entry, bath, doors, circulation and toilet. This is a structured feature vector. Unknown has both flags off. Distance is for triage only.

Open the exact approved source. Check location, availability and each reported feature or barrier against dated evidence such as measurements or an inspection. Keep unknowns unknown. Reject inconsistent or inadequate evidence. Record the evidence privately under an opaque identifier. No participant records, names, credentials, photos or clinical material belong in the index.

```sh
pnpm exec tsx scripts/housing/review.ts confirm REF REVISION EVIDENCE_ID
pnpm exec tsx scripts/housing/review.ts reject REF REVISION EVIDENCE_ID
pnpm exec tsx scripts/housing/review.ts revoke REF REVISION EVIDENCE_ID
```

Decisions are appended. Latest wins for the current revision and expires after seven days. Changed content or a lapse in freshness requires another review. Withdrawals suppress results immediately on ingestion. Failed fetches can leave the last observation visible until expiry (up to 24 hours). Revoke immediately on loss of permission and remove the source before restarting. Confirmed excludes synthetic data. Never infer SDA certification, ongoing vacancy or individual suitability.

## Authorised pilot only

Use a separate empty non-production installation, with the owner setting settings.synthetic to false before ingestion. Keep the synthetic project unchanged. Set PROPERTY_MODE=authorised, EXA_API_KEY, FIRECRAWL_API_KEY and PROPERTY_SOURCES (private JSON array of up to 100 exact URLs). Shape only, fictional example below.

```json
[{"ref":"fixture","lga":"16700","url":"https://example.org/fixture","permission":"permit-001","until":"2030-01-01T00:00:00Z"}]
```

An operator must check permission for automated retrieval, third-party processing, retention and display, public DNS and redirect behaviour before registration. Permission identifiers are operator attestations. The code does not validate contracts. Maintain a separate rights register and retention process. Exa prioritises registered URLs only. Firecrawl attempts every eligible URL even if discovery fails. Enforce provider spend limits before starting. Restart on manifest changes. Validate provider responses on permitted pages before unattended use. No raw page body is persisted. Rule-based extraction can miss context, negation and changes. No public API or dashboard publication is enabled.
