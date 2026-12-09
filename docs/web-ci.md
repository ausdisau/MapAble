# Canonical web release checks

The active web workflows live in the repository-root `.github/workflows`
directory. Web dependency installation and application commands run from
`apps/web`; the native application retains its separate workflow and dependency
root. The older files in `apps/web/.github/workflows` are preserved source history,
not active canonical GitHub Actions entry points.

## Checks and coverage

All four workflows run for every pull request, pushes to `main`, and manual
dispatches. They deliberately have no path filters: changes to `apps/web/app`,
`lib`, `prisma`, `tests`, manifests, shared packages, or root workflows must all
receive the same checks. Web security also runs daily.

| Workflow                | Check names                                               | Evidence required                                                                                                                                                                       |
| ----------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web-ci.yml`            | Web quality, tests and build                              | Gate regression tests, Prisma validation/client generation, package/domain boundaries, feature and release-evidence gates, types, formatting, lint, full Vitest suite, production build |
| `web-migrations.yml`    | Web migration integrity and schema; Web migrate from zero | Migration order and history integrity, complete schema comparison, every migration applied successfully to an empty disposable database                                                 |
| `web-security.yml`      | Web static security and dependency audit                  | Existing secret-pattern, environment, route-authentication, file-upload and public-data checks; production dependency advisory gate                                                     |
| `web-accessibility.yml` | Web public and authenticated accessibility                | Chromium/axe tests against the built application with synthetic participant, provider, coordinator and admin fixtures                                                                   |

These definitions consolidate the substantive legacy CI/Quality checks and lift
the migration, local security, production-claim and accessibility checks to the
canonical root. They do not configure hosted Semgrep, CodeQL, deployment services,
or branch-protection rules. Existing mobile workflows remain unchanged. A new
workflow definition is not evidence that its checks have passed: record the
checks and logs for the actual reviewed commit before a release decision.

## Runtime and isolation

The workflows use Node 24 and pnpm 10.12.1, with the cache keyed by
`apps/web/pnpm-lock.yaml` and frozen-lockfile installation. All repository token
permissions are read-only, checkout does not persist Git credentials, and no
repository secrets are referenced.

Database jobs use a disposable Postgres 16 service bound to localhost with
synthetic credentials. Schema push supports isolated unit/browser fixtures only.
The separate migration-from-zero job must still succeed; schema coherence does
not prove migration history. Neither database command points to an external
environment. No workflow deploys, provisions a hosted resource, publishes a
package, or changes deployed application feature flags.

The accessibility job enables Local only for one synthetic, explicitly approved
offering. Its optional seed rejects non-loopback database hosts and database names
other than `mapable_a11y` before any seed writes. The participant browser journey
uses real search and save APIs, checks keyboard focus and axe results, reopens the
persisted Care draft, and denies another account access. It also sends two
concurrent saves with one idempotency key and requires one creation and one replay
with the same request ID; changed input under that key must return a conflict.
There are no intercepted or mocked requests in this acceptance path. Production
Local defaults remain disabled.

Dependency audit failures, unavailable comparison history, migration errors and
existing test failures stay failures. The security workflow retains the current
reviewed, expiring dependency advisory exception mechanism; this change adds no
exceptions and does not soften the gate. Browser and migration diagnostics are
retained as short-lived Actions artifacts.

## Comparison commits and monorepo paths

For pull requests, change-based gates compare against the PR base commit. For
pushes they use the event's previous commit. Manual runs and all-zero initial-push
events resolve `HEAD^`; if that commit or a merge ancestor is unavailable, the
workflow fails rather than running an empty comparison. Full history is checked
out for the affected jobs.

`check-domain-ownership.ts` and `check-migration-integrity.ts` locate the web root
from their own file location and use application-relative, null-delimited Git
diffs. This works from either the canonical repository root or `apps/web` and also
preserves standalone-repository behavior. Git arguments are passed without shell
interpolation, so API route parentheses and spaces in filenames remain literal.

In CI, a missing or all-zero `BASE_SHA`, a missing commit, or a failed diff is a
hard failure. Outside CI, omitting the base performs only the explicitly labelled
local structural/document check. To scan a local commit range, set `BASE_SHA` to a
fetched ancestor before running the scripts.

Historical migration body changes and deletions fail unless the existing repair
evidence explicitly covers the affected path. New migrations and byte-identical
renames remain allowed. A malformed repair-evidence file fails instead of being
treated as empty evidence.

## Focused verification

Run from `apps/web` with Node 24:

```bash
node --test tests/ci/monorepo-gates.test.mjs
```

The tests create temporary Git repositories and execute the real gates. They
exercise monorepo library/API writes, owner and orchestration paths, native-path
isolation, unchanged historical writes, standalone compatibility, missing and
unrelated comparison commits, migration edits and renames, deletions, and repair
evidence. The fixtures do not alter the application repository or use a database.
