#!/usr/bin/env tsx
/**
 * Migration integrity:
 * - reject duplicate timestamps
 * - reject db push references in production runbooks
 * - when BASE_SHA is set, reject edits to historical migration.sql bodies
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(process.argv[1]!), "../..");
const MIGRATIONS_DIR = path.join(ROOT, "prisma", "migrations");

const PRODUCTION_RUNBOOK_GLOBS = [
  "docs/operations",
  "docs/PRODUCTION_CLAIMS.md",
  "docs/RELEASE_PROCESS.md",
  "README.md",
];

function listMigrationDirs(): string[] {
  return fs
    .readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

function checkDuplicateTimestamps(dirs: string[]): string[] {
  const errors: string[] = [];
  const seen = new Map<string, string>();
  for (const name of dirs) {
    const ts = name.slice(0, 14);
    if (!/^\d{14}$/.test(ts)) {
      errors.push(`Folder missing 14-digit timestamp: ${name}`);
      continue;
    }
    if (seen.has(ts)) {
      errors.push(`Duplicate timestamp ${ts}: ${seen.get(ts)} and ${name}`);
    } else {
      seen.set(ts, name);
    }
  }
  return errors;
}

function walkMarkdown(dir: string, files: string[] = []): string[] {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkMarkdown(full, files);
    else if (entry.name.endsWith(".md")) files.push(full);
  }
  return files;
}

function checkDbPushInProductionRunbooks(): string[] {
  const errors: string[] = [];
  const files: string[] = [];
  for (const rel of PRODUCTION_RUNBOOK_GLOBS) {
    const abs = path.join(ROOT, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
      walkMarkdown(abs, files);
    } else if (fs.existsSync(abs)) {
      files.push(abs);
    }
  }

  // High-risk: instructions that tell operators to db push against production
  const dangerous = /prisma\s+db\s+push|npx\s+prisma\s+db\s+push/i;
  const productionContext =
    /production|prod\b|live\b|migrate deploy|go-live|preflight/i;

  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    if (!dangerous.test(text)) continue;
    // Allow explicit "do not use db push in production" warnings
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (!dangerous.test(line)) continue;
      const window = lines.slice(Math.max(0, i - 2), i + 3).join(" ");
      if (
        /do not|never|avoid|not\s+rely|warn/i.test(window) &&
        /db\s+push/i.test(window)
      ) {
        continue;
      }
      if (productionContext.test(window) || productionContext.test(file)) {
        errors.push(
          `${path.relative(ROOT, file)}:${i + 1} references db push in a production-adjacent runbook`,
        );
      }
    }
  }
  return errors;
}

function loadAllowedRepairs(): Set<string> {
  const allowPath = path.join(
    ROOT,
    "scripts",
    "ci",
    "allowed-migration-repairs.json",
  );
  if (!fs.existsSync(allowPath)) return new Set();
  const raw = JSON.parse(fs.readFileSync(allowPath, "utf8")) as {
    repairs?: Array<{ path: string }>;
  };
  return new Set((raw.repairs ?? []).map((r) => r.path.replace(/\\/g, "/")));
}

function git(args: string[]): string {
  return execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 20 * 1024 * 1024,
  });
}

function comparisonBase(): string | null {
  const base =
    process.env.BASE_SHA ||
    process.env.GITHUB_BASE_SHA ||
    process.env.GITHUB_EVENT_BEFORE;
  if (!base || /^0+$/.test(base)) {
    if (
      process.env.GITHUB_ACTIONS === "true" ||
      (process.env.CI && process.env.CI !== "false" && process.env.CI !== "0")
    ) {
      throw new Error(
        "BASE_SHA is required in CI; provide a fetched comparison commit (not an all-zero push SHA).",
      );
    }
    return null;
  }
  return git([
    "rev-parse",
    "--verify",
    "--end-of-options",
    `${base}^{commit}`,
  ]).trim();
}

function checkHistoricalMigrationEdits(): string[] {
  const base = comparisonBase();
  if (!base) {
    console.log(
      "Local structural check only: set BASE_SHA to check migration history",
    );
    return [];
  }

  const allowed = loadAllowedRepairs();
  const errors: string[] = [];
  // --relative makes both the allowlist and subsequent path checks application-
  // relative in a monorepo. Read rename pairs in one diff so a renamed historical
  // migration cannot masquerade as a brand-new migration when checked alone.
  const changes = git([
    "diff",
    "--relative",
    "--no-ext-diff",
    "--name-status",
    "--find-renames",
    "-z",
    `${base}...HEAD`,
    "--",
    "prisma/migrations",
  ])
    .split("\0")
    .filter(Boolean);

  for (let i = 0; i < changes.length; ) {
    const status = changes[i++]!;
    const original = changes[i++];
    const target = status.startsWith("R") ? changes[i++] : original;
    if (!original || !target) {
      throw new Error("Incomplete migration name-status diff");
    }
    if (
      !original.endsWith("migration.sql") &&
      !target.endsWith("migration.sql")
    ) {
      continue;
    }
    if (allowed.has(target)) {
      console.log(`ALLOW listed historical repair: ${target}`);
      continue;
    }
    if (status === "A") continue;
    if (status === "R100" && target.endsWith("migration.sql")) continue;
    errors.push(
      `Historical migration SQL changed (${status}): ${original}${target !== original ? ` -> ${target}` : ""}`,
    );
  }
  return errors;
}

function main(): void {
  const dirs = listMigrationDirs();
  const errors = [
    ...checkDuplicateTimestamps(dirs),
    ...checkDbPushInProductionRunbooks(),
    ...checkHistoricalMigrationEdits(),
  ];

  if (errors.length > 0) {
    console.error("Migration integrity check FAILED:");
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log(
    `OK: migration integrity (${dirs.length} dirs, no duplicate timestamps)`,
  );
}

try {
  main();
} catch (error) {
  console.error(
    "Migration integrity check FAILED:",
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
}
