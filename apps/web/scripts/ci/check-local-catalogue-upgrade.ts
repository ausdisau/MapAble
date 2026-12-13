#!/usr/bin/env tsx
/** Bootstrap the verified base Prisma schema in a NEW local disposable database,
 * restore its explicitly marked catalogue invariants, and apply only added SQL
 * migrations. The final Prisma diff is a hard gate; unsupported invariants are
 * checked separately. This helper never connects to a remote database. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const appRoot = path.resolve(path.dirname(process.argv[1]!), "../..");
const repositoryRoot = path.resolve(appRoot, "../..");
const artifactRoot = process.env.RUNNER_TEMP ?? os.tmpdir();
const work = fs.mkdtempSync(
  path.join(artifactRoot, "local-catalogue-upgrade-"),
);
const logPath = path.join(artifactRoot, "local-catalogue-upgrade.log");
const migrationPrefix = "apps/web/prisma/migrations/";
const migrationPath =
  /^apps\/web\/prisma\/migrations\/(\d{14})_[a-zA-Z0-9_-]+\/migration\.sql$/;
const invariantMarker =
  "-- Local catalogue invariants deliberately use no time-dependent partial indexes.";

function git(args: string[]): string {
  return execFileSync("git", args, {
    cwd: repositoryRoot,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}
function run(
  name: string,
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): string {
  fs.appendFileSync(logPath, `\n## ${name}\n`);
  try {
    const result = execFileSync(executable, args, {
      cwd: appRoot,
      env,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    fs.appendFileSync(logPath, result);
    return result;
  } catch (error) {
    if (error && typeof error === "object") {
      const output = error as Record<string, unknown>;
      for (const key of ["stdout", "stderr"] as const) {
        if (key in output) fs.appendFileSync(logPath, String(output[key]));
      }
    }
    throw new Error(
      `${name} failed. Inspect local-catalogue-upgrade.log; no drift was suppressed.`,
    );
  }
}

function main() {
  if (
    process.env.MAPABLE_LOCAL_SYNTHETIC_TESTS !== "true" ||
    process.env.NODE_ENV !== "test"
  ) {
    throw new Error("Explicit synthetic test mode is required.");
  }
  const supplied = process.env.LOCAL_CATALOGUE_UPGRADE_DATABASE_URL;
  if (!supplied)
    throw new Error(
      "Explicit upgrade database URL is required; there is no DATABASE_URL fallback.",
    );
  const target = new URL(supplied);
  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
    decodeURIComponent(target.pathname.slice(1)) !==
      "mapable_local_catalogue_upgrade_synthetic"
  ) {
    throw new Error(
      "Upgrade rehearsal requires the named local disposable database.",
    );
  }
  const suppliedBase = process.env.BASE_SHA;
  if (!suppliedBase || !/^[a-f0-9]{40,64}$/i.test(suppliedBase))
    throw new Error("A verified nonzero BASE_SHA is required.");
  const base = git([
    "rev-parse",
    "--verify",
    "--end-of-options",
    `${suppliedBase}^{commit}`,
  ]).trim();
  git(["merge-base", "--is-ancestor", base, "HEAD"]);
  fs.writeFileSync(
    logPath,
    `Base commit: ${base}\nCurrent commit: ${git(["rev-parse", "HEAD"]).trim()}\n`,
  );

  const baseFiles = git([
    "ls-tree",
    "-rz",
    "--name-only",
    base,
    "--",
    "apps/web/prisma",
  ])
    .split("\0")
    .filter(Boolean);
  const schemas = baseFiles.filter((file) => file.endsWith(".prisma"));
  if (!schemas.length)
    throw new Error("The comparison commit has no Prisma schema.");
  const baseSchema = path.join(work, "base-prisma");
  for (const file of schemas) {
    const relative = file.slice("apps/web/prisma/".length);
    if (
      !file.startsWith("apps/web/prisma/") ||
      relative.split("/").includes("..")
    )
      throw new Error("Unexpected base schema path.");
    const destination = path.join(baseSchema, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, git(["show", `${base}:${file}`]));
  }

  const changes = git([
    "diff",
    "--no-ext-diff",
    "--no-renames",
    "--name-status",
    "-z",
    base,
    "HEAD",
    "--",
    migrationPrefix,
  ])
    .split("\0")
    .filter(Boolean);
  const added: string[] = [];
  for (let i = 0; i < changes.length; i += 2) {
    const status = changes[i];
    const file = changes[i + 1];
    if (!file) throw new Error("Incomplete migration comparison.");
    if (!file.endsWith("/migration.sql")) continue;
    if (!migrationPath.test(file) || status !== "A")
      throw new Error(
        `Historical migration SQL cannot be rewritten in this upgrade rehearsal: ${file}`,
      );
    added.push(file);
  }
  added.sort();
  const historical = baseFiles
    .filter((file) => migrationPath.test(file))
    .sort();
  const latestBaseTimestamp = historical.at(-1)?.match(migrationPath)?.[1];
  if (
    latestBaseTimestamp &&
    added.some((file) => file.match(migrationPath)![1] <= latestBaseTimestamp)
  ) {
    throw new Error(
      "A new migration must follow every base migration timestamp.",
    );
  }
  fs.writeFileSync(
    path.join(artifactRoot, "local-catalogue-upgrade-plan.json"),
    JSON.stringify(
      { base, head: git(["rev-parse", "HEAD"]).trim(), migrations: added },
      null,
      2,
    ),
  );
  const baseInvariantBlocks: Array<{ file: string; sql: string }> = [];
  for (const file of historical) {
    const historicalSql = git(["show", `${base}:${file}`]);
    const marker = historicalSql.indexOf(invariantMarker);
    if (marker < 0) continue;
    if (
      historicalSql.indexOf(
        invariantMarker,
        marker + invariantMarker.length,
      ) !== -1
    )
      throw new Error("Ambiguous baseline invariant marker.");
    baseInvariantBlocks.push({ file, sql: historicalSql.slice(marker) });
  }

  const psqlEnv = {
    ...process.env,
    PGPASSWORD: decodeURIComponent(target.password),
  };
  const psqlArgs = [
    "--no-psqlrc",
    "--set=ON_ERROR_STOP=1",
    "--host",
    target.hostname.replace(/^\[|\]$/g, ""),
    "--port",
    target.port || "5432",
    "--username",
    decodeURIComponent(target.username),
  ];
  const database = "mapable_local_catalogue_upgrade_synthetic";
  // Plain CREATE deliberately fails if an existing database has this name.
  // Rehearsal must never drop or overwrite an existing database.
  run(
    "Create empty disposable upgrade database",
    "psql",
    [
      ...psqlArgs,
      "--dbname",
      "postgres",
      "--command",
      `CREATE DATABASE ${database}`,
    ],
    psqlEnv,
  );
  const apply = (name: string, filename: string) =>
    run(
      name,
      "psql",
      [...psqlArgs, "--dbname", database, "--file", filename],
      psqlEnv,
    );
  let sql = run("Generate base Prisma schema SQL", "pnpm", [
    "exec",
    "prisma",
    "migrate",
    "diff",
    "--from-empty",
    "--to-schema-datamodel",
    baseSchema,
    "--script",
  ]);
  if (
    baseInvariantBlocks.some((block) =>
      block.sql.includes('CREATE INDEX "local_catalogue_offering_id_c_idx"'),
    )
  ) {
    // Prisma models the named index but cannot express its collation. Replace
    // only this generated baseline statement with its exact base-migration SQL.
    // The final database/schema diff is still run unchanged, and the catalog
    // assertion below independently checks the resulting C collation.
    const generatedIndex =
      /^CREATE INDEX "local_catalogue_offering_id_c_idx" ON "local_catalogue_entries"\("offeringId"\);\r?$/gm;
    const occurrences = sql.match(generatedIndex) ?? [];
    if (occurrences.length !== 1)
      throw new Error(
        "Expected exactly one Prisma baseline declaration for the catalogue collation index.",
      );
    sql = sql.replace(
      generatedIndex,
      "-- The exact base catalogue invariant block supplies this C-collation index.",
    );
  }
  const baselineSql = path.join(work, "base-schema.sql");
  fs.writeFileSync(baselineSql, sql);
  apply("Apply base Prisma schema", baselineSql);

  // A Prisma datamodel does not encode triggers, CHECK constraints or index
  // collations. For bases that already contain Stage 2, retain the catalogue's
  // explicitly marked original invariant blocks rather than inventing them or
  // claiming a schema-only bootstrap represents all historical SQL behaviour.
  for (const block of baseInvariantBlocks) {
    const invariantSql = path.join(
      work,
      `${path.basename(path.dirname(block.file))}-invariants.sql`,
    );
    fs.writeFileSync(invariantSql, block.sql);
    apply(`Restore base catalogue invariants from ${block.file}`, invariantSql);
  }
  for (const file of added) {
    const migrationSql = path.join(
      work,
      `${path.basename(path.dirname(file))}.sql`,
    );
    fs.writeFileSync(migrationSql, git(["show", `HEAD:${file}`]));
    apply(`Apply added migration ${file}`, migrationSql);
  }
  run("Compare upgraded database with current complete Prisma schema", "pnpm", [
    "exec",
    "prisma",
    "migrate",
    "diff",
    "--from-url",
    supplied,
    "--to-schema-datamodel",
    "prisma",
    "--exit-code",
  ]);
  apply(
    "Verify custom catalogue invariants after upgrade",
    path.join(appRoot, "scripts/ci/local-catalogue-invariants.sql"),
  );
  console.log(
    `PASS: upgraded verified base ${base.slice(0, 12)} through ${added.length} added migrations; schema diff and catalogue invariants passed.`,
  );
}

try {
  main();
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : "Catalogue upgrade rehearsal failed.",
  );
  process.exitCode = 1;
}
