#!/usr/bin/env tsx
/**
 * Changed-domain ownership heuristic.
 * Flags PRs that *introduce* foreign domain aggregate writes in non-owner packages.
 * Pre-existing write sites (e.g. only touched by import-order lint) are not failed.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Anchor both filesystem and Git paths to this application, even when invoked
// from the monorepo root. Git's default diff paths are repository-relative.
const ROOT = path.resolve(path.dirname(process.argv[1]!), "../..");

const OWNERSHIP: Array<{
  ownerPrefixes: string[];
  foreignWriteHints: RegExp[];
  domain: string;
}> = [
  {
    domain: "billing",
    ownerPrefixes: [
      "lib/billing/",
      "lib/billing/core/",
      "lib/invoices/",
      "app/api/billing/",
      "app/api/invoices/",
      "prisma/",
    ],
    foreignWriteHints: [
      /BillingInvoice|prisma\.billingInvoice|prisma\.invoice\./i,
    ],
  },
  {
    domain: "transport",
    ownerPrefixes: [
      "lib/transport/",
      "lib/transport/routing/",
      "app/api/transport/",
      "app/api/driver/",
      "prisma/",
    ],
    foreignWriteHints: [
      /TransportTrip|prisma\.transportTrip|TransportBooking/i,
    ],
  },
  {
    domain: "consent",
    ownerPrefixes: [
      "lib/consent/",
      "app/api/consent/",
      "app/api/consents/",
      "prisma/",
    ],
    foreignWriteHints: [/ConsentRecord|prisma\.consentRecord/i],
  },
  {
    domain: "care",
    ownerPrefixes: ["lib/care/", "app/api/care/", "prisma/"],
    foreignWriteHints: [
      /CareBooking|CareRequest|prisma\.careBooking|prisma\.careRequest/i,
    ],
  },
];

/** Known cross-domain orchestration / adapter packages (documented, not new SoTs). */
const CROSS_DOMAIN_ALLOWLIST = [
  "lib/orchestration/",
  "lib/matching/",
  "lib/ai/matching/",
  "lib/ai/platform/",
  "lib/platform/mission-portfolio/",
  "lib/ai/mission-copilot/",
  "lib/ai/case-copilot/",
  "lib/programmes/",
  "lib/payouts/",
  "lib/research/national-insights/",
  "lib/ndis/",
  "lib/support/coordinator/",
  "lib/bookings/graph/",
  "lib/bookings/",
  "lib/understanding/",
  "lib/act/",
  "lib/aura-harness/",
];

function isOwner(file: string, ownerPrefixes: string[]): boolean {
  return ownerPrefixes.some(
    (p) => file === p || file.startsWith(p) || file.startsWith("./" + p),
  );
}

function isAllowlisted(file: string): boolean {
  return CROSS_DOMAIN_ALLOWLIST.some((p) => file.startsWith(p));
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
  // Resolve to a commit before constructing a revision range; do not interpolate
  // environment input into a shell command or silently accept a missing base.
  return git([
    "rev-parse",
    "--verify",
    "--end-of-options",
    `${base}^{commit}`,
  ]).trim();
}

function changedFiles(base: string): string[] {
  return git([
    "diff",
    "--relative",
    "--no-ext-diff",
    "--name-only",
    "-z",
    `${base}...HEAD`,
    "--",
    ".",
  ])
    .split("\0")
    .filter(Boolean);
}

function addedDiffLines(base: string, file: string): string {
  const patch = git([
    "diff",
    "--relative",
    "--no-ext-diff",
    "--no-textconv",
    `${base}...HEAD`,
    "--",
    file,
  ]);
  return patch
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1))
    .join("\n");
}

function main(): void {
  const ownershipDoc = path.join(
    ROOT,
    "docs",
    "remediation",
    "DOMAIN_OWNERSHIP.md",
  );
  if (!fs.existsSync(ownershipDoc)) {
    console.error("FAIL: docs/remediation/DOMAIN_OWNERSHIP.md missing");
    process.exit(1);
  }

  const base = comparisonBase();
  if (!base) {
    console.log(
      "OK: DOMAIN_OWNERSHIP.md present (local document-only check; set BASE_SHA to scan changes)",
    );
    process.exit(0);
  }

  const files = changedFiles(base).filter(
    (f) =>
      (f.startsWith("lib/") || f.startsWith("app/api/")) &&
      (f.endsWith(".ts") || f.endsWith(".tsx")),
  );

  const errors: string[] = [];

  for (const file of files) {
    if (isAllowlisted(file)) continue;

    const added = addedDiffLines(base, file);
    if (!added.trim()) continue;

    const writes =
      /\.create\(|\.update\(|\.upsert\(|\.delete\(|\.createMany\(|\.updateMany\(/;
    if (!writes.test(added)) continue;

    for (const rule of OWNERSHIP) {
      if (isOwner(file, rule.ownerPrefixes)) continue;
      if (rule.foreignWriteHints.some((re) => re.test(added))) {
        errors.push(
          `${file} introduces ${rule.domain} aggregate writes outside owner packages (${rule.ownerPrefixes.join(", ")})`,
        );
      }
    }
  }

  if (errors.length > 0) {
    console.error("Domain ownership check FAILED:");
    for (const e of errors) console.error(`  - ${e}`);
    console.error(
      "See docs/remediation/DOMAIN_OWNERSHIP.md — mutate via declared service boundaries only.",
    );
    process.exit(1);
  }

  console.log(
    `OK: domain ownership (${files.length} changed lib/api files; only new write hunks checked)`,
  );
}

try {
  main();
} catch (error) {
  console.error(
    "Domain ownership check FAILED:",
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
}
