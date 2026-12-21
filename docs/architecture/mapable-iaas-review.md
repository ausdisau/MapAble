# MapAble Intelligence-as-a-Service (IaaS) — review proposal v0.1

Status: proposed; no deployed endpoint, permission grants, billing or public launch. IaaS means Intelligence-as-a-Service here. Extend the canonical MapAble platform, not a competing directory.

## Verified repository anchors (source inspection, not runtime verification)
- apps/web/mcp/careos/server.ts: existing local MCP network framework, mission validation and synthetic continuity; default ceiling L2_RECOMMEND.
- apps/web/mcp/av/server.ts: existing local advisory AV tools; external route estimates must not receive private addresses until reviewed.
- apps/web/intelligence/config.ts: fail-closed global and module flags.
- apps/web/app/api/access/search/route.ts: accessibility place matching; review projection, publication consent, freshness and rate limits before external exposure.
- apps/web/app/api/intelligence/platform-brief/route.ts: existing authenticated brief; preserve session/authority checks.
- apps/web/app/api/jobs/route.ts: authenticated job listing and permission-protected draft creation. Add a separate published-only projection after review; do not proxy unrestricted query status.
- apps/web/app/api/transport, providers, provider-finder, search: existing route families; inspect individual handlers before claiming availability.
- apps/web/app/robots.ts and sitemap.ts: existing public allowlist and sitemap. Sitemap currently references demo accessibility places and local demo content; verify no fictional records are indexed as real. Audit public-route gate and canonical origin; do not change crawl rules blindly.
- prototypes/housing-intelligence on the separate POC branch is a synthetic experiment, not an existing production service.

## Architecture
MapAble remains the system of record. A proposed Vercel Streamable HTTP MCP adapter calls approved existing domain services in process or a narrow authenticated API. No arbitrary URL, generic SQL, unbounded query, privileged session reuse, public participant data or direct DB access from an AI client. Keep existing application routes, RBAC, participant authority, Prisma and billing boundary. Do not host a duplicate operational data store.

Public discoverability is distinct from authenticated MCP use:
1. Public human-readable, canonical, accessible explanatory pages and verified publication-authorized entity pages; sitemap only approved URLs; honest timestamps, freshness, demo badges/noindex for synthetic records. Structured data must match visible content; search crawler access does not ensure inclusion.
2. Private invitation-only MCP endpoint: discover a narrow catalog, invoke explicitly enabled tools with OAuth access tokens, consent, tenant and object checks; never expose unauthenticated production search initially.
3. Review public read-only discovery later, with separate low-risk projection, rate limit and abuse controls. No search engine crawling of accounts or APIs. robots.txt is not a security control.

## Utility contracts
See catalog.json. Each tool is a proposed contract, disabled until individually reviewed. Outputs carry state (verified, reported, unknown, stale, synthetic), provenance, observed_at when known, canonical source URL where licensed, limitations and next steps. Missing evidence is not a pass. Do not infer actual vacancies, worker shifts, fares, accessibility assurance, plan approval, booking or clinical advice. Essential participant search and urgent assistance should remain free; paid professional utilities are a proposal only.

## Authorization and data
Validate issuer, audience, signature, expiry, scope, tenant membership and object rights on every invocation; consent is specific to purpose and revocable. Existing MapAble authorization remains authoritative. Use short-lived tokens, narrow scopes, PKCE and approved callback URIs; no static admin secrets in clients. Never accept principal/tenant from tool input. Authenticated data no-store; no cross-tenant caching. Minimize derived constraints, never export raw FCA/NDIS records to search vendors. Treat web result text as untrusted, escape output, never follow embedded instructions. Bound inputs/results/concurrency, vendor credit budgets, timeouts; log operation ID, outcome, latency and policy decision without raw prompts, health data, location or tokens. No side effects, no contact, claims, booking, payment or transaction execution in v0.1. Emergency guidance and human handoff must stay available independent of credits.

## Commercial gate
Reuse existing billing system only after review. Define a measured completed-operation unit; deduplicate retries by tenant/operation/request key, never charge failed work or crawler requests. A synthetic ledger test is not a billing integration. No NDIS claiming or representation of reimbursement. Separate ranking from commercial benefit. Subscription terms and usage visibility to customers; no top-up without explicit approval.

## Release gates
A. Source inventory and contract review (this document).
B. Synthetic contract tests, isolation/access-denial cases; no public endpoint.
C. OAuth, revocation, audit redaction, rate limits, prompt injection, safe error, output projection and accessibility tests on a protected preview.
D. Confirm source licences and publication rights, freshness policy, participant co-design and WCAG 2.2 AA including keyboard/switch/AAC. Check existing public deployment and sitemap from runtime; exclude synthetic pages.
E. Separate human approval for real data, commercial billing, external connectors, public crawler/discovery policy, DNS and production deploy. No merge or deployment authorized by this document.

ChatGPT/Claude connection requires reachable compatible MCP endpoint and permissions; Gemini consumer connector availability is region-dependent. A Skill is reusable workflow instructions, not a deployed endpoint. No plugin is declared connected until a verified tool call succeeds.
