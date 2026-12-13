/** Manual opt-in benchmark. Use a fresh, disposable synthetic PostgreSQL database.
 * Measures the production query service (DB round trip + validation + signing),
 * not an HTTP API, deployment, cold-start budget or Neon performance guarantee.
 * Example: NODE_ENV=test MAPABLE_LOCAL_SYNTHETIC_TESTS=true
 * MAPABLE_LOCAL_SYNTHETIC_BENCHMARK=true MAPABLE_LOCAL_SYNTHETIC_DATABASE_URL=...
 * MAPABLE_LOCAL_BENCHMARK_COUNT=100000 MAPABLE_LOCAL_BENCHMARK_SCENARIO=dense
 * MAPABLE_LOCAL_BENCHMARK_OUTPUT=/absolute/path/result.json
 * pnpm exec tsx scripts/ci/benchmark-local-catalogue.ts
 * The dedicated database must set statement_timeout between 1 ms and 15 s
 * before this process connects. Fixture loading alone has a 120 s local limit.
 */
import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { availableParallelism, cpus, totalmem } from "node:os";
import { performance } from "node:perf_hooks";

import { Prisma, PrismaClient } from "@prisma/client";

import {
  LOCAL_CATALOGUE_POLICY_VERSION,
  localSearchV2Schema,
  type LocalSearchV2,
} from "../../lib/local/catalogue-contracts";
import {
  buildLocalCatalogueQuery,
  searchPersistentLocalOfferings,
} from "../../lib/local/catalogue-query";

function assertTarget() {
  const raw = process.env.MAPABLE_LOCAL_SYNTHETIC_DATABASE_URL;
  if (
    process.env.NODE_ENV !== "test" ||
    process.env.MAPABLE_LOCAL_SYNTHETIC_TESTS !== "true" ||
    process.env.MAPABLE_LOCAL_SYNTHETIC_BENCHMARK !== "true" ||
    !raw
  ) {
    throw new Error(
      "Benchmark requires explicit test environment, synthetic and benchmark opt-ins, and a dedicated URL.",
    );
  }
  const url = new URL(raw);
  if (
    !["postgresql:", "postgres:"].includes(url.protocol) ||
    decodeURIComponent(url.pathname.slice(1)) !==
      "mapable_local_catalogue_synthetic"
  ) {
    throw new Error(
      "Refusing a database outside the reserved synthetic target.",
    );
  }
  // Exercise twenty simultaneous database requests, rather than a four-slot queue.
  url.searchParams.set("connection_limit", "20");
  url.searchParams.set("pool_timeout", "30");
  return url.toString();
}

function round(value: number) {
  return Math.round(value * 1000) / 1000;
}
function percentile(values: number[], fraction: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length
    ? round(sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)]!)
    : null;
}

async function seed(
  db: Prisma.TransactionClient,
  count: number,
  scenario: "spread" | "dense",
) {
  const prefix = `bench-${count}-${scenario}-${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const organisationId = `${prefix}-org`;
  const actorId = `${prefix}-actor`;
  const [{ now }] = await db.$queryRaw<
    Array<{ now: Date }>
  >`SELECT clock_timestamp() AS now`;
  const asserted = new Date(now.getTime() - 86400000);
  const expires = new Date(now.getTime() + 7 * 86400000);
  const permissionExpires = new Date(now.getTime() + 30 * 86400000);
  const hash = createHash("sha256").update(prefix).digest("hex");
  const authority = JSON.stringify({
    version: 1,
    synthetic: true,
    actorUserId: actorId,
    organisationId,
  });
  const rows = await db.providerServiceOffering.count();
  if (rows !== 0)
    throw new Error(
      "Benchmark requires a fresh database with zero service offerings.",
    );
  await db.user.create({
    data: {
      id: actorId,
      name: "Synthetic benchmark actor",
      email: `${prefix}@example.invalid`,
      primaryRole: "mapable_admin",
      passwordHash: "synthetic-not-a-login",
    },
  });
  await db.organisation.create({
    data: {
      id: organisationId,
      name: "Synthetic benchmark provider",
      organisationType: "care_provider",
      status: "active",
      verificationStatus: "verified",
    },
  });
  await db.$executeRaw`INSERT INTO provider_service_offerings
    (id, "organisationId", "serviceType", title, description, "updatedAt")
    SELECT ${prefix} || '-' || lpad(g::text, 6, '0') || '-o', ${organisationId}, ${prefix},
      'Synthetic benchmark service', 'Synthetic benchmark data only.', ${now}
    FROM generate_series(1, ${count}) AS g`;
  await db.$executeRaw`INSERT INTO local_catalogue_entries
    ("offeringId", "organisationId", "updatedAt")
    SELECT id, "organisationId", ${now} FROM provider_service_offerings WHERE "organisationId" = ${organisationId}`;
  await db.$executeRaw`INSERT INTO local_offering_revisions
    (id, "offeringId", "organisationId", "revisionNumber", "sourceDraftVersion", "organisationName", title, description,
     "serviceTypeLabel", "serviceTypeKey", "publicContentHash", "sourceOfferingUpdatedAt", "submittedById", "submittedAt")
    SELECT ${prefix} || '-' || lpad(g::text, 6, '0') || '-r', ${prefix} || '-' || lpad(g::text, 6, '0') || '-o',
      ${organisationId}, 1, 1, 'Synthetic benchmark provider', 'Synthetic benchmark service', 'Synthetic benchmark data only.',
      ${prefix}, ${prefix}, ${hash}, ${now}, ${actorId}, ${asserted}
    FROM generate_series(1, ${count}) AS g`;
  await db.$executeRaw`INSERT INTO local_coverages
    (id, "revisionId", "offeringId", "organisationId", "coverageKey", "suburbKey", "stateCode", "sourceLabel", "scopeLabel", "deliveryMode", "assertedAt", "validFrom", "expiresAt")
    SELECT ${prefix} || '-' || lpad(g::text, 6, '0') || '-c', ${prefix} || '-' || lpad(g::text, 6, '0') || '-r',
      ${prefix} || '-' || lpad(g::text, 6, '0') || '-o', ${organisationId}, 'site-1',
      CASE WHEN ${scenario} = 'dense' OR g % 5 = 0 THEN 'benchmark hub' ELSE 'benchmark suburb ' || (g % 99)::text END,
      'NSW', CASE WHEN ${scenario} = 'dense' OR g % 5 = 0 THEN 'benchmark hub NSW' ELSE 'benchmark suburb ' || (g % 99)::text || ' NSW' END,
      'Synthetic declared service site', 'AT_PROVIDER', ${asserted}, ${asserted}, ${expires}
    FROM generate_series(1, ${count}) AS g`;
  await db.$executeRaw`INSERT INTO provider_capability_evidence
    (id, "organisationId", "serviceType", geography, capability, "communicationSupport", "mobilityFeatures", source,
     "verificationStatus", "permittedPurposes", "effectiveAt", "expiresAt", "updatedAt")
    SELECT ${prefix} || '-' || lpad(g::text, 6, '0') || '-e', ${organisationId}, ${prefix}, coverage."sourceLabel",
      'step free', ARRAY[CASE WHEN g % 17 = 0 THEN 'aac' ELSE 'telephone' END], ARRAY['step free'],
      'Synthetic reviewed evidence', 'verified', ARRAY['mapable_local_public_catalogue'], ${asserted}, ${expires}, ${now}
    FROM generate_series(1, ${count}) AS g
    JOIN local_coverages AS coverage ON coverage.id = ${prefix} || '-' || lpad(g::text, 6, '0') || '-c'
    WHERE g % 4 = 0`;
  await db.$executeRaw`INSERT INTO local_feature_assertions
    (id, "coverageId", "organisationId", kind, "featureKey", label, value, basis,
     "assertedAt", "validFrom", "expiresAt", "sourceEvidenceId", "expectedEvidenceVersion",
     "evidenceScopeReviewedAt", "evidenceScopeReviewerId", "evidenceScopeReceipt")
    SELECT ${prefix} || '-' || lpad(g::text, 6, '0') || '-a' || feature.kind, coverage.id, ${organisationId},
      feature.kind::"LocalFeatureKind", feature.key, feature.key, 'SUPPORTED',
      CASE WHEN g % 4 = 0 THEN 'EVIDENCE_REVIEWED' ELSE 'PROVIDER_DECLARED' END::"LocalAssertionBasis",
      ${asserted}, ${asserted}, ${expires},
      CASE WHEN g % 4 = 0 THEN ${prefix} || '-' || lpad(g::text, 6, '0') || '-e' ELSE NULL END,
      CASE WHEN g % 4 = 0 THEN 1 ELSE NULL END,
      CASE WHEN g % 4 = 0 THEN ${asserted}::timestamptz ELSE NULL END,
      CASE WHEN g % 4 = 0 THEN ${actorId} ELSE NULL END,
      CASE WHEN g % 4 = 0 THEN jsonb_build_object(
        'version', 1, 'scopeApproved', true, 'policyVersion', ${LOCAL_CATALOGUE_POLICY_VERSION}::text,
        'organisationId', ${organisationId}::text, 'offeringId', coverage."offeringId", 'revisionId', coverage."revisionId",
        'coverageId', coverage.id, 'serviceTypeKey', ${prefix}::text, 'sourceServiceTypeKey', ${prefix}::text,
        'featureKind', feature.kind, 'featureKey', feature.key,
        'sourceEvidenceId', ${prefix} || '-' || lpad(g::text, 6, '0') || '-e', 'sourceEvidenceVersion', 1,
        'sourceServiceType', ${prefix}::text, 'sourceVerificationStatus', 'verified', 'sourceGeography', coverage."sourceLabel",
        'permittedPurpose', 'mapable_local_public_catalogue', 'reviewedById', ${actorId}::text)
      ELSE NULL END
    FROM generate_series(1, ${count}) AS g
    JOIN local_coverages AS coverage ON coverage.id = ${prefix} || '-' || lpad(g::text, 6, '0') || '-c'
    CROSS JOIN LATERAL (VALUES ('ACCESS', 'step free'), ('COMMUNICATION', CASE WHEN g % 17 = 0 THEN 'aac' ELSE 'telephone' END)) AS feature(kind, key)`;
  // Facts are inserted before grants, respecting the immutable publication boundary.
  await db.$executeRaw`INSERT INTO local_publication_grants
    (id, "revisionId", "offeringId", "organisationId", "publicContentHash", "termsVersion", "authorisedById", "authorityReceipt", "authorisedAt", "validFrom", "validUntil")
    SELECT ${prefix} || '-' || lpad(g::text, 6, '0') || '-g', ${prefix} || '-' || lpad(g::text, 6, '0') || '-r',
      ${prefix} || '-' || lpad(g::text, 6, '0') || '-o', ${organisationId}, ${hash}, 'synthetic-benchmark-v1',
      ${actorId}, ${authority}::jsonb, ${asserted}, ${asserted}, ${permissionExpires}
    FROM generate_series(1, ${count}) AS g`;
  await db.$executeRaw`INSERT INTO local_publication_decisions
    (id, "grantId", "revisionId", "offeringId", "organisationId", outcome, "publicContentHash", "reviewerId", "authorityReceipt", "policyVersion", reason, "decidedAt", "validUntil")
    SELECT ${prefix} || '-' || lpad(g::text, 6, '0') || '-d', ${prefix} || '-' || lpad(g::text, 6, '0') || '-g',
      ${prefix} || '-' || lpad(g::text, 6, '0') || '-r', ${prefix} || '-' || lpad(g::text, 6, '0') || '-o',
      ${organisationId}, 'APPROVED', ${hash}, ${actorId}, ${authority}::jsonb, ${LOCAL_CATALOGUE_POLICY_VERSION},
      'Synthetic benchmark approval', ${asserted}, ${permissionExpires}
    FROM generate_series(1, ${count}) AS g`;
  await db.$executeRaw`UPDATE local_catalogue_entries AS entry
    SET status = 'PUBLISHED', version = 1, "currentDecisionId" = decision.id
    FROM local_publication_decisions AS decision
    WHERE entry."offeringId" = decision."offeringId" AND entry."organisationId" = ${organisationId}`;
  if (process.env.MAPABLE_LOCAL_BENCHMARK_SKIP_ANALYZE !== "true")
    await db.$executeRaw`ANALYZE`;
  const expected: string[] = [];
  for (let i = 1; i <= count && expected.length < 50; i++) {
    if (i % 17 === 0 && (scenario === "dense" || i % 5 === 0)) {
      expected.push(`${prefix}-${String(i).padStart(6, "0")}-o`);
    }
  }
  const query = localSearchV2Schema.parse({
    catalogueVersion: 2,
    suburb: "benchmark hub",
    state: "NSW",
    serviceType: prefix,
    accessFeatures: ["step free"],
    communicationCapabilities: ["aac"],
    deliveryMode: "AT_PROVIDER",
    limit: 50,
  });
  return { query, expected, prefix };
}

async function measure(
  db: PrismaClient,
  query: LocalSearchV2,
  expected: string[],
  concurrency: number,
  waves: number,
) {
  const times: number[] = [];
  const errors: string[] = [];
  const started = performance.now();
  for (let wave = 0; wave < waves; wave++) {
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        const start = performance.now();
        try {
          const result = await searchPersistentLocalOfferings(query, db);
          const elapsed = performance.now() - start;
          if (
            JSON.stringify(result.results.map((item) => item.offeringId)) !==
              JSON.stringify(expected) ||
            result.results.some((item) => item.availability !== "unknown")
          ) {
            throw new Error("Incorrect bounded eligible result set");
          }
          times.push(elapsed);
        } catch (error) {
          errors.push(
            error instanceof Prisma.PrismaClientKnownRequestError
              ? error.code
              : error instanceof Error
                ? error.name
                : "UnknownError",
          );
        }
      }),
    );
  }
  return {
    concurrency,
    requestedSamples: concurrency * waves,
    successfulSamples: times.length,
    errors,
    p50Ms: percentile(times, 0.5),
    p95Ms: percentile(times, 0.95),
    maxMs: times.length ? round(Math.max(...times)) : null,
    wallTimeMs: round(performance.now() - started),
    samplesMs: times.map(round),
  };
}

async function main() {
  const url = assertTarget();
  const count = Number(process.env.MAPABLE_LOCAL_BENCHMARK_COUNT ?? 10000);
  const scenario = process.env.MAPABLE_LOCAL_BENCHMARK_SCENARIO ?? "spread";
  if (
    ![10000, 100000].includes(count) ||
    (scenario !== "spread" && scenario !== "dense")
  )
    throw new Error("Choose 10000/100000 offerings and spread/dense scenario.");
  const db = new PrismaClient({ datasourceUrl: url, log: [] });
  process.env.MAPABLE_LOCAL_ENABLED = "true";
  process.env.MAPABLE_LOCAL_CATALOGUE_MODE = "persistent";
  process.env.MAPABLE_LOCAL_REQUESTS_ENABLED = "false";
  process.env.MAPABLE_LOCAL_TOKEN_KEYS = JSON.stringify({
    benchmark: Buffer.alloc(32, 39).toString("base64"),
  });
  process.env.MAPABLE_LOCAL_TOKEN_ACTIVE_KEY_ID = "benchmark";
  try {
    const timeouts = await db.$queryRaw<Array<{ milliseconds: number }>>`
      SELECT setting::integer AS milliseconds
      FROM pg_settings WHERE name = 'statement_timeout'`;
    if (
      !timeouts[0] ||
      timeouts[0].milliseconds < 1 ||
      timeouts[0].milliseconds > 15000
    ) {
      throw new Error(
        "The dedicated synthetic database must enforce a statement_timeout of at most 15 seconds before connecting.",
      );
    }
    const seedStarted = performance.now();
    const fixture = await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET LOCAL statement_timeout = '120s'`;
        return seed(tx, count, scenario);
      },
      { timeout: 240000, maxWait: 10000 },
    );
    console.log(
      `BENCH_PROGRESS seeded ${count} ${scenario} offerings in ${round(performance.now() - seedStarted)} ms`,
    );
    const settings = await db.$queryRaw<
      Array<Record<string, string>>
    >`SELECT current_setting('server_version') AS version,
      current_setting('shared_buffers') AS shared_buffers, current_setting('work_mem') AS work_mem,
      current_setting('statement_timeout') AS statement_timeout, current_setting('jit') AS jit,
      current_setting('fsync') AS fsync, current_setting('synchronous_commit') AS synchronous_commit,
      current_setting('TimeZone') AS timezone, pg_jit_available()::text AS jit_available`;
    const planning = await db.$queryRaw<unknown[]>(
      Prisma.sql`EXPLAIN (FORMAT JSON) ${buildLocalCatalogueQuery(fixture.query)}`,
    );
    const outputPath = process.env.MAPABLE_LOCAL_BENCHMARK_OUTPUT;
    if (outputPath)
      await writeFile(
        outputPath.replace(/\.json$/, "-planning.json"),
        JSON.stringify(
          { count, scenario, settings: settings[0], planning },
          null,
          2,
        ),
      );
    const plan = await db.$queryRaw<unknown[]>(
      Prisma.sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${buildLocalCatalogueQuery(fixture.query)}`,
    );
    if (process.env.MAPABLE_LOCAL_BENCHMARK_PREFLIGHT_ONLY === "true") {
      if (outputPath)
        await writeFile(
          outputPath,
          JSON.stringify(
            { count, scenario, settings: settings[0], planning, explain: plan },
            null,
            2,
          ),
        );
      console.log(`BENCH_PROGRESS preflight complete ${count} ${scenario}`);
      return;
    }
    console.log(`BENCH_PROGRESS explained ${count} ${scenario}`);
    // Warm the query path, then exercise each pool connection beyond the first
    // five executions where PostgreSQL can reconsider prepared-statement plans.
    const serialWarmup = await measure(
      db,
      fixture.query,
      fixture.expected,
      1,
      6,
    );
    const serial = await measure(db, fixture.query, fixture.expected, 1, 20);
    console.log(
      `BENCH_PROGRESS serial ${count} ${scenario} p95=${serial.p95Ms}ms errors=${serial.errors.length}`,
    );
    const concurrentWarmup = await measure(
      db,
      fixture.query,
      fixture.expected,
      20,
      6,
    );
    const concurrent = await measure(
      db,
      fixture.query,
      fixture.expected,
      20,
      3,
    );
    console.log(
      `BENCH_PROGRESS concurrent ${count} ${scenario} p95=${concurrent.p95Ms}ms errors=${concurrent.errors.length}`,
    );
    const output = {
      measuredAt: new Date().toISOString(),
      measurement:
        "production query service including database round trip, strict DTO validation and token signing; excludes HTTP routing/network, browser, deployment and cold start",
      environment: {
        localSynthetic: true,
        neonPerformance: false,
        node: process.version,
        logicalCpus: availableParallelism(),
        cpuModel: cpus()[0]?.model,
        sharedHostMemoryBytes: totalmem(),
        settings: settings[0],
      },
      corpus: {
        offerings: count,
        scenario,
        localities: scenario === "spread" ? 100 : 1,
        hubFraction: scenario === "spread" ? 0.2 : 1,
        requiredFeatures: ["ACCESS:step free", "COMMUNICATION:aac"],
        reviewedEvidenceFraction: 0.25,
        eligibleRule:
          "offering ordinal divisible by 17, within the selected hub",
        pageLimit: 50,
        expectedResultCount: fixture.expected.length,
      },
      warmup: {
        serial: serialWarmup,
        concurrent: concurrentWarmup,
      },
      serial,
      concurrent,
      explain: plan,
      provisionalWarmServiceTarget: {
        p95Ms: 750,
        concurrency: 20,
        met:
          serialWarmup.errors.length === 0 &&
          concurrentWarmup.errors.length === 0 &&
          concurrent.errors.length === 0 &&
          concurrent.p95Ms !== null &&
          concurrent.p95Ms <= 750,
        notAProductionSlo: true,
      },
    };
    if (outputPath)
      await writeFile(outputPath, JSON.stringify(output, null, 2));
    console.log(
      JSON.stringify({
        count,
        scenario,
        serialP50: serial.p50Ms,
        serialP95: serial.p95Ms,
        concurrentP50: concurrent.p50Ms,
        concurrentP95: concurrent.p95Ms,
        errors: serial.errors.length + concurrent.errors.length,
        targetMet: output.provisionalWarmServiceTarget.met,
      }),
    );
    if (
      serial.errors.length ||
      concurrent.errors.length ||
      serialWarmup.errors.length ||
      concurrentWarmup.errors.length
    )
      process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
