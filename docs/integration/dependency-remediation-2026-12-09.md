# Dependency remediation — 9 December 2026

## Current state

**Implemented, not independently verified in production.** The patched lockfile
passes the existing high/critical production audit policy with no exceptions.
Frozen installation, application schema validation/client generation and the
saved Prisma compatibility tests have passed locally. Full TypeScript, application
lint, formatting and 1,893 application tests also passed on this graph. Hosted
checks must still be evaluated on the final PR commit before release.

## Inherited baseline and scope

The restored Web security job for PR #54 at
`2fba353a146fc660dd9a27b965e6d98c0da36bc7` failed on seven advisory exceptions
that expired on 11 September 2026. The gate checks expiry before reporting
unresolved advisories. A separate production audit using pinned pnpm 10.12.1 on
9 December found **39 high and 6 critical advisory records across 20 packages**,
plus 49 moderate and 9 low records. These are registry advisory records, not 45
independently demonstrated exploitable application paths.

The dependency manifests, lockfile and advisory exceptions were unchanged between
canonical base `4b8e848d8dae958e925cc46a158ac3485988ec53` and that PR head. These
versions and exceptions therefore predate the Local integration; the restored
gate exposed the inherited state.

[Failing hosted audit job](https://github.com/ausdisau/MapAble/actions/runs/48263310722/job/148162343901)

The repair retains React 18, Next 15, Prisma/client 6.19.2 and pnpm 10.12.1.
It updates the affected package families within their existing major versions,
aligns `eslint-config-next` with Next 15.5.29, and narrows existing Axios, WebSocket
and Effect override ranges to their current major versions. The existing sharp
pin advances to 0.35.5. Same-major floor overrides cover Cross-spawn 7, Engine.IO
6, Socket.IO parser 4, Nano ID 3 and Source Map JS 1, including the inherited
Cross-spawn instance in ESLint tooling. The sole forced cross-major override is
the explicitly tested, parent-qualified Deepmerge change described below.

The compatible parent updates also select upstream transitive major changes,
including Hono's Node adapter, Express's Content-Disposition dependency and
MapLibre internals. These are recorded in the regenerated lockfile; retaining
the application's major versions does not mean every internal dependency stays
on its original major version.

No exception is added or renewed, and the audit's severity threshold, expiry
checks, registry-error handling and exact dependency-path policy remain intact.
All seven expired exceptions were removed only after the patched raw audit
established that their advisory IDs were absent.

## Architecture

The repair changes the existing `apps/web` dependency graph and its release
checks. Zod resolves to 4.6.7 in the web application and the contracts,
domain-provider, domain-transport, domain-workforce and intelligence-kernel
workspaces; their five manifests are updated together. MCP resolves to 1.32.2,
and Next and `eslint-config-next` both resolve to 15.5.29. Prisma/client remains
6.19.2. Root mobile manifests and the separate native application are unchanged.

The Local/Core ownership, participant-facing behavior and feature gates remain
as described in the [stage 1 integration record](local-core-stage-1.md).

## Patched floors verified against registry metadata

These minimums cover the initial high/critical findings. The lockfile records the
exact selected versions, including newer compatible fixes selected in the same
package families. Next 15.5.29 is used rather than the 15.5.28 high/critical floor
because the same audit also reports a later Next patch for a moderate finding.

| Package                     | Initial version | Patched floor       | Resolved version | High/critical records |
| --------------------------- | --------------- | ------------------- | ---------------- | --------------------: |
| `@modelcontextprotocol/sdk` | 1.29.0          | 1.32.0              | 1.32.2           |                     4 |
| `axios`                     | 1.18.1          | 1.20.0              | 1.22.0           |                     7 |
| `body-parser`               | 2.2.2           | 2.4.0               | 2.4.0            |                     1 |
| `cross-spawn`               | 7.0.6           | 7.1.1               | 7.1.2            |                     3 |
| `deepmerge-ts`              | 7.1.5           | 8.0.0, scoped below | 8.0.0            |                     1 |
| `effect`                    | 3.22.0          | 3.22.1              | 3.22.6           |                     1 |
| `engine.io`                 | 6.6.8           | 6.6.13              | 6.6.13           |                     3 |
| `fast-uri`                  | 3.1.2           | 3.1.7               | 3.1.9            |                     7 |
| `follow-redirects`          | 1.16.0          | 1.16.2              | 1.16.3           |                     3 |
| `hono`                      | 4.12.23         | 4.12.25             | 4.13.24          |                     1 |
| `ip-address`                | 10.2.0          | 10.3.1              | 10.7.7           |                     1 |
| `maplibre-gl`               | 5.24.0          | 5.24.1              | 5.24.1           |                     1 |
| `nanoid`                    | 3.3.16          | 3.3.18              | 3.3.20           |                     1 |
| `next`                      | 15.5.21         | 15.5.28             | 15.5.29          |                     4 |
| `proxy-addr`                | 2.0.7           | 2.0.8               | 2.0.8            |                     1 |
| `sharp`                     | 0.35.3          | 0.35.5              | 0.35.5           |                     2 |
| `socket.io-parser`          | 4.2.6           | 4.2.7               | 4.2.7            |                     1 |
| `source-map-js`             | 1.2.1           | 1.2.2               | 1.3.0            |                     1 |
| `ws`                        | 8.21.1          | 8.23.0              | 8.23.1           |                     1 |
| `zod`                       | 4.3.6           | 4.6.6               | 4.6.7            |                     1 |

The MCP dependency range in installed `@openai/agents-core@0.13.5` accepts the
patched 1.x SDK. Socket.IO's existing `~6.6.0` and `~4.2.4` transitive ranges
accept the patched Engine.IO and parser versions. The other targeted transitive
updates fit the existing parent ranges or the already-present security overrides.
Prisma 6.19.3 was inspected as an alternative, but its configuration package still
pins `deepmerge-ts@7.1.5`; that patch alone does not remove this finding.

## Deepmerge compatibility decision

`@prisma/config@6.19.2` pins vulnerable Deepmerge 7.1.5. The maintainer identifies
8.0.0 as the fix and documents breaking Map-merging and `deepmergeInto` behavior.
Consequently, a global major override was not accepted.

The approved override is limited to this exact parent:

```json
"@prisma/config@6.19.2>deepmerge-ts": "8.0.0"
```

Inspection of the installed Prisma configuration loader showed it imports only
`deepmerge` and passes it to `c12` with `extend: false`; it does not call
`deepmergeInto`. The application currently uses `package.json#prisma`, with no
`prisma.config` file. Those observations reduce the compatibility surface but do
not substitute for execution evidence.

Before changing the application lockfile, a disposable project installed exact
Prisma/client 6.19.2 with this parent-specific override. Its loader results matched
the original 7.1.5 loader for plain/nested configuration, schema/migration paths,
array values and a function-valued studio adapter. Invalid and absent config
behavior passed. Prisma schema validation, client generation, SQLite migration
deployment and migration status also passed; inspection confirmed the migrated
table and completed migration record.

The reproducible regression is saved in
`apps/web/tests/ci/prisma-config-compatibility.test.mjs` and invoked by Web CI after
Prisma generation. It checks the actual resolved versions and absence of a global
Deepmerge override, config loading behavior, and validation/generation/migration
against an isolated SQLite fixture. Generated files and database data remain in
the temporary fixture. Native-engine info diagnostics are enabled for that test.
This is scoped compatibility evidence, not certification of arbitrary Deepmerge
8 Map behavior or a substitute for the full PostgreSQL migration jobs.

Run from `apps/web` after a frozen installation:

```bash
node --test tests/ci/prisma-config-compatibility.test.mjs
corepack pnpm exec prisma validate
corepack pnpm exec prisma generate
corepack pnpm audit --prod --json
```

## Audit and verification record

Both audit snapshots were collected on 9 December 2026 with pnpm 10.12.1.

| Evidence                  | Before repair | After repair |
| ------------------------- | ------------: | -----------: |
| Critical advisory records |             6 |            0 |
| High advisory records     |            39 |            0 |
| Moderate advisory records |            49 |            3 |
| Low advisory records      |             9 |            4 |
| Advisory exceptions       |    7, expired |            0 |

The remaining records affect `yaml` (moderate), `postcss` (moderate),
`postcss-selector-parser` (one moderate and one low), `esbuild` (low),
`@simplewebauthn/server` (low) and `@ai-sdk/provider-utils` (low). They remain
visible to the raw audit; no lower-severity result is presented as resolved.
The unfiltered JSON audit exits nonzero while these records remain, whereas
the unchanged high/critical gate passes with zero active exceptions.

Before removing the exceptions, the patched audit was compared with all seven
IDs: `GHSA-88FW-HQM2-52QC`, `GHSA-V2HH-GCRM-F6HX`, `GHSA-4C8G-83QW-93J6`,
`GHSA-7P8R-X3MC-P8W7`, `GHSA-MWP4-54F8-5FHR`, `GHSA-2M8V-J782-FHVR` and
`GHSA-2V37-7H3G-55P8`. None remained in the result.

The patched graph passed pinned-pnpm frozen installation, application Prisma
schema validation and Prisma client generation. The saved compatibility test
passed all three cases, including isolated SQLite migration deployment/status.
The saved raw audit also passed `parseAuditJson`, `parseAllowlistJson` and
`evaluateProductionAudit` from the unchanged `prod-audit-lib.ts`, reporting
`highCount: 0` and `activeExceptionCount: 0`. This avoided the unrelated global
pnpm binary when checking the pinned snapshot locally. Web CI uses its pinned
pnpm installation for the actual audit script.

Full application TypeScript, application lint and formatting passed on the
patched graph. The full Vitest suite passed 1,893 tests across 351 files, with
two explicitly optional Billing database tests skipped in one file because no
local PostgreSQL instance was used. All 95 Local tests passed within that run.
Hosted PostgreSQL migration, browser and complete release checks remain required
on the final commit. The frozen installation retains the existing
React Leaflet 5/React 18 peer warning; this security repair does not change that
previously inherited compatibility issue.

## Accessibility and participant impact

The package repair does not add a participant interaction or claim new
accessibility support. It protects the existing Local discovery and Care draft
journeys from the listed dependency findings. Keyboard, screen reader and
participant workflow acceptance checks remain the release evidence described
in the [stage 1 integration record](local-core-stage-1.md); they must be rerun
against the patched dependency graph.

## Privacy and consent

The existing consent, permissions and data minimisation boundaries are unchanged.
The stage 1 deterministic checks, human review, fallback and audit boundaries
remain in force; dependency updates do not enable AI execution or expand access
to participant data. The compatibility fixture uses synthetic local SQLite data.

## Failure recovery

If the patched graph fails a release check, keep Local disabled, correct the
dependency or compatibility issue and rerun the affected gates before release.
Do not renew an expired exception or lower the audit threshold to proceed.
Package and lockfile changes must be corrected together; reverting to the
inherited vulnerable graph cannot be counted as passing security validation.

## Primary sources

- [Deepmerge advisory and patched version](https://github.com/advisories/GHSA-ggr8-5vv4-36mx)
- [Deepmerge 8 maintainer release notes and breaking changes](https://github.com/RebeccaStevens/deepmerge-ts/releases/tag/v8.0.0)
- [Next image optimization advisory and sharp requirement](https://github.com/advisories/GHSA-2464-fhr4-w9xw)
- [MapLibre advisory and 5.24.1 backport](https://github.com/advisories/GHSA-jrc7-96c5-q579)
- [MCP maintainer advisory and 1.32.0 fix](https://github.com/modelcontextprotocol/typescript-sdk/security/advisories/GHSA-22jm-h49p-29qw)
- [Zod advisory and 4.6.6 fix](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)
- [Published Prisma configuration 6.19.2 metadata](https://registry.npmjs.org/@prisma/config/6.19.2)
- [Published Prisma configuration 6.19.3 metadata](https://registry.npmjs.org/@prisma/config/6.19.3)

Published candidate versions, engines and parent ranges were checked with
`corepack pnpm view <package>@<version> version engines dependencies --json`.
