import { createHash } from "node:crypto";

import { LocalCatalogueError } from "@/lib/local/catalogue-authority";
import type { LocalCatalogueDraftContentV2 } from "@/lib/local/catalogue-contracts";
import { localSuburbSchema, normaliseLocalValue } from "@/lib/local/contracts";

export const LOCAL_PUBLICATION_TERMS_VERSION = "local-publication-1";
export const LOCAL_PUBLICATION_PURPOSE = "mapable_local_public_catalogue";
const MAX_ASSERTION_AGE_MS = 90 * 24 * 60 * 60 * 1_000;
const MAX_PUBLICATION_TERM_MS = 365 * 24 * 60 * 60 * 1_000;

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

export function catalogueDigest(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
}

function completeText(value: string, maximum: number): boolean {
  return (
    value.trim().length > 0 &&
    value.length <= maximum &&
    Array.from(value).every(
      (c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127,
    )
  );
}

function completeDescription(value: string): boolean {
  return (
    value.trim().length > 0 &&
    value.length <= 2000 &&
    Array.from(value).every(
      (c) =>
        [9, 10, 13].includes(c.charCodeAt(0)) ||
        (c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127),
    )
  );
}

export function validateAssertionDates(
  input: {
    assertedAt: string | null;
    validFrom: string | null;
    expiresAt: string | null;
  },
  now: Date,
): boolean {
  if (!input.assertedAt || !input.validFrom || !input.expiresAt) return false;
  const asserted = Date.parse(input.assertedAt);
  const from = Date.parse(input.validFrom);
  const until = Date.parse(input.expiresAt);
  return (
    [asserted, from, until].every(Number.isFinite) &&
    asserted <= now.getTime() &&
    from >= asserted &&
    from <= now.getTime() &&
    until > now.getTime() &&
    until > from &&
    until <= asserted + MAX_ASSERTION_AGE_MS
  );
}

/** Preserve partial drafts. Only this separately validated projection can submit. */
export function buildLocalPublicationPreview(
  organisationName: string,
  draft: LocalCatalogueDraftContentV2,
  now: Date,
) {
  const errors: string[] = [];
  if (!completeText(organisationName, 200))
    errors.push("The organisation needs a public display name.");
  if (!completeText(draft.title, 120))
    errors.push("Enter a title for the public listing.");
  if (!completeDescription(draft.description))
    errors.push("Enter a description for the public listing.");
  if (!completeText(draft.serviceTypeLabel, 100))
    errors.push("Enter the service type.");
  if (draft.coverages.length === 0)
    errors.push("Declare at least one service coverage option.");
  const seenCoverage = new Set<string>();
  const coverages = draft.coverages.map((coverage, i) => {
    const prefix = `Coverage ${i + 1}`;
    const suburb = localSuburbSchema.safeParse(coverage.suburb);
    if (!suburb.success)
      errors.push(`${prefix}: enter a valid suburb or town.`);
    if (seenCoverage.has(coverage.coverageKey))
      errors.push(`${prefix}: its coverage reference is repeated.`);
    seenCoverage.add(coverage.coverageKey);
    if (
      !completeText(coverage.sourceLabel, 200) ||
      !completeText(coverage.scopeLabel, 200)
    ) {
      errors.push(
        `${prefix}: describe the declared area and this delivery option or site.`,
      );
    }
    if (!validateAssertionDates(coverage, now)) {
      errors.push(
        `${prefix}: dates must be current and expire within 90 days of the actual declaration.`,
      );
    }
    const seenFeatures = new Set<string>();
    const assertions = coverage.assertions.map((assertion, j) => {
      const featureKey = normaliseLocalValue(assertion.featureKey);
      const key = `${assertion.kind}:${featureKey}`;
      if (
        !completeText(featureKey, 80) ||
        !completeText(assertion.label, 120)
      ) {
        errors.push(
          `${prefix}, feature ${j + 1}: enter a feature and its label.`,
        );
      }
      if (seenFeatures.has(key))
        errors.push(`${prefix}: the same kind of feature is repeated.`);
      seenFeatures.add(key);
      if (
        assertion.value === "SUPPORTED" &&
        !validateAssertionDates(assertion, now)
      ) {
        errors.push(
          `${prefix}, feature ${j + 1}: a positive claim needs current dates and an expiry within 90 days.`,
        );
      }
      if (
        assertion.basis === "PROVIDER_DECLARED" &&
        assertion.sourceEvidenceId
      ) {
        errors.push(
          `${prefix}, feature ${j + 1}: select reviewed evidence to attach a source.`,
        );
      }
      if (
        assertion.basis === "EVIDENCE_REVIEWED" &&
        !assertion.sourceEvidenceId
      ) {
        errors.push(
          `${prefix}, feature ${j + 1}: identify the evidence to be reviewed.`,
        );
      }
      return { ...assertion, featureKey, label: assertion.label.trim() };
    });
    return {
      ...coverage,
      suburb: suburb.success ? suburb.data : coverage.suburb,
      sourceLabel: coverage.sourceLabel.trim(),
      scopeLabel: coverage.scopeLabel.trim(),
      assertions,
    };
  });
  const content = {
    ...draft,
    organisationName: organisationName.trim(),
    title: draft.title.trim(),
    description: draft.description.trim(),
    serviceTypeLabel: draft.serviceTypeLabel.trim(),
    coverages,
  };
  return {
    content,
    publicContentHash: catalogueDigest(content),
    valid: errors.length === 0,
    errors,
  };
}

export function validatePublicationTerm(validUntil: string, now: Date): Date {
  const until = new Date(validUntil);
  const maximum = now.getTime() + MAX_PUBLICATION_TERM_MS;
  if (
    !Number.isFinite(until.getTime()) ||
    until <= now ||
    until.getTime() > maximum
  ) {
    throw new LocalCatalogueError(
      "INVALID_PUBLICATION_TERM",
      400,
      "Publication permission must expire in the future and within 365 days.",
    );
  }
  return until;
}
