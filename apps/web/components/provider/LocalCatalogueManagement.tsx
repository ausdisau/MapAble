"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  localCatalogueDraftContentV2Schema,
  type LocalCatalogueDraftContentV2,
} from "@/lib/local/catalogue-contracts";
import { LOCAL_STATES } from "@/lib/local/contracts";

const inputClass =
  "min-h-11 min-w-0 w-full max-w-full rounded-lg border border-input bg-background px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const boxClass =
  "min-w-0 max-w-full space-y-4 rounded-xl border border-border p-4 sm:p-6";
const modes = {
  AT_PARTICIPANT: "At the participant’s location",
  AT_PROVIDER: "At the provider’s site",
  REMOTE: "Remote support",
  UNSPECIFIED: "Not yet specified",
} as const;
const visibilityLabels: Record<string, string> = {
  UNPUBLISHED: "Not public",
  PUBLISHED: "Published, subject to current permission and evidence",
  SUSPENDED: "Suspended from discovery",
  WITHDRAWN: "Withdrawn from discovery",
};

// These schemas parse the explicitly selected management response; private
// participant records and underlying Prisma rows are never rendered here.
const organisationSchema = z.object({ id: z.string(), name: z.string() });
const organisationsSchema = z.object({
  organisations: z.array(organisationSchema).max(50),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});
const inventoryItemSchema = z.object({
  offeringId: z.string(),
  title: z.string(),
  sourceOfferingUpdatedAt: z.string(),
  status: z.string(),
  entryVersion: z.number(),
  draftVersion: z.number(),
});
const inventorySchema = z.object({
  offerings: z.array(inventoryItemSchema).max(50),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});
const previewContentSchema = localCatalogueDraftContentV2Schema.extend({
  organisationName: z.string().optional(),
});
const evidenceSourceSchema = z.object({
  id: z.string(),
  source: z.string(),
  serviceType: z.string(),
  geography: z.string().nullable(),
  status: z.string(),
  permittedPurposes: z.array(z.string()),
  effectiveAt: z.string(),
  expiresAt: z.string().nullable(),
  localEvidenceVersion: z.number(),
  capability: z.string().optional(),
  communicationSupport: z.array(z.string()).optional(),
  mobilityFeatures: z.array(z.string()).optional(),
  revoked: z.boolean().optional(),
  disputed: z.boolean().optional(),
});
const pendingAssertionSchema = z.object({
  id: z.string(),
  kind: z.string(),
  featureKey: z.string(),
  coverageId: z.string(),
  basis: z.string(),
  sourceEvidenceId: z.string().nullable(),
  scopeLabel: z.string().optional(),
  suburb: z.string().optional(),
  state: z.string().nullable().optional(),
  source: evidenceSourceSchema.nullable().optional(),
});
const detailSchema = z.object({
  offeringId: z.string(),
  organisationId: z.string(),
  sourceOfferingUpdatedAt: z.string(),
  status: z.string(),
  entryVersion: z.number(),
  draftVersion: z.number(),
  termsVersion: z.string(),
  publicationVisibility: z
    .object({
      visible: z.boolean(),
      reasons: z.array(z.string()),
      permissionExpiresAt: z.string().nullable(),
    })
    .optional(),
  content: localCatalogueDraftContentV2Schema,
  preview: z.object({
    publicContentHash: z.string(),
    content: previewContentSchema,
    valid: z.boolean(),
    errors: z.array(z.string()),
  }),
  pendingGrant: z
    .object({
      id: z.string(),
      revisionId: z.string(),
      publicContentHash: z.string(),
      validUntil: z.string(),
      reviewStatus: z
        .enum(["AWAITING_REVIEW", "CHANGES_REQUESTED", "REJECTED"])
        .default("AWAITING_REVIEW"),
      content: previewContentSchema,
      assertions: z.array(pendingAssertionSchema).default([]),
    })
    .nullable(),
  currentPublic: z
    .object({
      revisionId: z.string(),
      content: previewContentSchema,
    })
    .nullable()
    .optional(),
  evidenceSources: z.array(evidenceSourceSchema).max(50).default([]),
});
type Detail = z.infer<typeof detailSchema>;
type Coverage = LocalCatalogueDraftContentV2["coverages"][number];
type Assertion = Coverage["assertions"][number];

function localDate(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}
function fromLocalDate(value: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
function displayDate(value: string | null) {
  return value ? new Date(value).toLocaleString("en-AU") : "Not recorded";
}
function DateField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  return (
    <div className="space-y-2">
      <label className="block font-medium" htmlFor={id}>
        {label} (your local time)
      </label>
      <input
        className={inputClass}
        id={id}
        type="datetime-local"
        value={localDate(value)}
        onChange={(event) => onChange(fromLocalDate(event.target.value))}
      />
    </div>
  );
}
function TextField({
  id,
  label,
  value,
  onChange,
  maxLength = 200,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
}) {
  return (
    <div className="space-y-2">
      <label className="block font-medium" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={inputClass}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function newCoverage(): Coverage {
  return {
    coverageKey: crypto.randomUUID(),
    suburb: "",
    sourceLabel: "",
    scopeLabel: "",
    deliveryMode: "UNSPECIFIED",
    assertedAt: null,
    validFrom: null,
    expiresAt: null,
    assertions: [],
  };
}
function newAssertion(): Assertion {
  return {
    kind: "ACCESS",
    featureKey: "",
    label: "",
    value: "UNKNOWN",
    basis: "PROVIDER_DECLARED",
    assertedAt: null,
    validFrom: null,
    expiresAt: null,
    sourceEvidenceId: null,
  };
}
function evidenceState(content: LocalCatalogueDraftContentV2) {
  const positive = content.coverages
    .flatMap((coverage) => coverage.assertions)
    .filter((assertion) => assertion.value === "SUPPORTED");
  const unknown = positive.some(
    (assertion) =>
      !assertion.assertedAt || !assertion.validFrom || !assertion.expiresAt,
  );
  const expired = positive.some(
    (assertion) =>
      assertion.expiresAt && Date.parse(assertion.expiresAt) <= Date.now(),
  );
  if (expired)
    return "Some positive claims have expired; update them before review.";
  if (unknown)
    return "Some positive claims have incomplete dates; they cannot satisfy required features.";
  if (!positive.length)
    return "No positive access or communication claims are recorded.";
  return "Claim dates are recorded. Source, scope and permission checks still apply.";
}

/** One coverage and one feature editor at a time; a large draft stays navigable. */
function CoverageEditor({
  content,
  onChange,
  sources,
}: {
  content: LocalCatalogueDraftContentV2;
  onChange: (content: LocalCatalogueDraftContentV2) => void;
  sources: Detail["evidenceSources"];
}) {
  const [coverageIndex, setCoverageIndex] = useState(0);
  const [assertionIndex, setAssertionIndex] = useState(0);
  const index = Math.min(
    coverageIndex,
    Math.max(0, content.coverages.length - 1),
  );
  const coverage = content.coverages[index];
  const featureIndex = Math.min(
    assertionIndex,
    Math.max(0, (coverage?.assertions.length ?? 0) - 1),
  );
  const assertion = coverage?.assertions[featureIndex];
  const heading = useRef<HTMLHeadingElement>(null);
  const featureHeading = useRef<HTMLHeadingElement>(null);
  function changeCoverage(patch: Partial<Coverage>) {
    onChange({
      ...content,
      coverages: content.coverages.map((item, i) =>
        i === index ? { ...item, ...patch } : item,
      ),
    });
  }
  function changeAssertion(patch: Partial<Assertion>) {
    changeCoverage({
      assertions: coverage.assertions.map((item, i) =>
        i === featureIndex ? { ...item, ...patch } : item,
      ),
    });
  }
  function moveCoverage(next: number) {
    setCoverageIndex(next);
    setAssertionIndex(0);
    requestAnimationFrame(() => heading.current?.focus());
  }
  function moveAssertion(next: number) {
    setAssertionIndex(next);
    requestAnimationFrame(() => featureHeading.current?.focus());
  }
  return (
    <section aria-labelledby="catalogue-coverage-heading" className={boxClass}>
      <h3
        id="catalogue-coverage-heading"
        ref={heading}
        tabIndex={-1}
        className="text-xl font-semibold outline-none"
      >
        Service areas and settings
      </h3>
      <p>
        Declare each area and delivery setting separately. Access features apply
        only to the setting where you record them. Leave uncertain information
        incomplete and save a private draft.
      </p>
      {coverage ? (
        <>
          <nav
            aria-label="Service area editor pages"
            className="flex flex-wrap items-center gap-3"
          >
            <Button
              type="button"
              variant="outline"
              disabled={index === 0}
              onClick={() => moveCoverage(index - 1)}
            >
              Previous area
            </Button>
            <span>
              Area {index + 1} of {content.coverages.length}
            </span>
            <Button
              type="button"
              variant="outline"
              disabled={index + 1 >= content.coverages.length}
              onClick={() => moveCoverage(index + 1)}
            >
              Next area
            </Button>
          </nav>
          <TextField
            id="catalogue-area-suburb"
            label="Declared town or suburb"
            value={coverage.suburb}
            maxLength={100}
            onChange={(suburb) => changeCoverage({ suburb })}
          />
          <div className="space-y-2">
            <label htmlFor="catalogue-area-state" className="block font-medium">
              Declared state or territory
            </label>
            <select
              id="catalogue-area-state"
              className={inputClass}
              value={coverage.state ?? ""}
              onChange={(event) =>
                changeCoverage({
                  state: event.target.value
                    ? (event.target.value as Coverage["state"])
                    : undefined,
                })
              }
            >
              <option value="">Not yet specified</option>
              {LOCAL_STATES.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
          </div>
          <TextField
            id="catalogue-area-scope"
            label="Site or service setting description"
            value={coverage.scopeLabel}
            onChange={(scopeLabel) => changeCoverage({ scopeLabel })}
          />
          <TextField
            id="catalogue-area-source"
            label="Source of the service area information"
            value={coverage.sourceLabel}
            onChange={(sourceLabel) => changeCoverage({ sourceLabel })}
          />
          <div className="space-y-2">
            <label htmlFor="catalogue-area-mode" className="block font-medium">
              Delivery setting
            </label>
            <select
              id="catalogue-area-mode"
              className={inputClass}
              value={coverage.deliveryMode}
              onChange={(event) =>
                changeCoverage({
                  deliveryMode: event.target.value as Coverage["deliveryMode"],
                })
              }
            >
              {Object.entries(modes).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <DateField
            id="catalogue-area-asserted"
            label="Area information last checked"
            value={coverage.assertedAt}
            onChange={(assertedAt) => changeCoverage({ assertedAt })}
          />
          <DateField
            id="catalogue-area-valid"
            label="Area declaration valid from"
            value={coverage.validFrom}
            onChange={(validFrom) => changeCoverage({ validFrom })}
          />
          <DateField
            id="catalogue-area-expiry"
            label="Area declaration expires"
            value={coverage.expiresAt}
            onChange={(expiresAt) => changeCoverage({ expiresAt })}
          />
          <section
            aria-labelledby="catalogue-feature-heading"
            className={boxClass}
          >
            <h4
              id="catalogue-feature-heading"
              ref={featureHeading}
              tabIndex={-1}
              className="text-lg font-semibold outline-none"
            >
              Features for this setting
            </h4>
            {assertion ? (
              <>
                <nav
                  aria-label="Feature editor pages"
                  className="flex flex-wrap items-center gap-3"
                >
                  <Button
                    type="button"
                    variant="outline"
                    disabled={featureIndex === 0}
                    onClick={() => moveAssertion(featureIndex - 1)}
                  >
                    Previous feature
                  </Button>
                  <span>
                    Feature {featureIndex + 1} of {coverage.assertions.length}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={featureIndex + 1 >= coverage.assertions.length}
                    onClick={() => moveAssertion(featureIndex + 1)}
                  >
                    Next feature
                  </Button>
                </nav>
                <div className="space-y-2">
                  <label
                    htmlFor="catalogue-feature-kind"
                    className="block font-medium"
                  >
                    Feature category
                  </label>
                  <select
                    id="catalogue-feature-kind"
                    className={inputClass}
                    value={assertion.kind}
                    onChange={(event) =>
                      changeAssertion({
                        kind: event.target.value as Assertion["kind"],
                      })
                    }
                  >
                    <option value="ACCESS">Access</option>
                    <option value="COMMUNICATION">Communication</option>
                  </select>
                </div>
                <TextField
                  id="catalogue-feature-key"
                  label="Feature search term"
                  value={assertion.featureKey}
                  maxLength={80}
                  onChange={(featureKey) => changeAssertion({ featureKey })}
                />
                <TextField
                  id="catalogue-feature-label"
                  label="Feature description for the public"
                  value={assertion.label}
                  maxLength={120}
                  onChange={(label) => changeAssertion({ label })}
                />
                <div className="space-y-2">
                  <label
                    htmlFor="catalogue-feature-value"
                    className="block font-medium"
                  >
                    What is known about this feature?
                  </label>
                  <select
                    id="catalogue-feature-value"
                    className={inputClass}
                    value={assertion.value}
                    onChange={(event) =>
                      changeAssertion({
                        value: event.target.value as Assertion["value"],
                      })
                    }
                  >
                    <option value="UNKNOWN">Unknown</option>
                    <option value="SUPPORTED">Supported in this setting</option>
                    <option value="NOT_SUPPORTED">
                      Not supported in this setting
                    </option>
                  </select>
                </div>
                <div className="space-y-2">
                  <label
                    htmlFor="catalogue-feature-basis"
                    className="block font-medium"
                  >
                    Basis for the claim
                  </label>
                  <select
                    id="catalogue-feature-basis"
                    className={inputClass}
                    value={assertion.basis}
                    onChange={(event) =>
                      changeAssertion({
                        basis: event.target.value as Assertion["basis"],
                        sourceEvidenceId:
                          event.target.value === "PROVIDER_DECLARED"
                            ? null
                            : assertion.sourceEvidenceId,
                      })
                    }
                  >
                    <option value="PROVIDER_DECLARED">
                      Provider declaration
                    </option>
                    <option value="EVIDENCE_REVIEWED">
                      Supporting evidence requiring scope review
                    </option>
                  </select>
                </div>
                {assertion.basis === "EVIDENCE_REVIEWED" ? (
                  <>
                    <TextField
                      id="catalogue-feature-source"
                      label="Evidence reference from your provider records"
                      value={assertion.sourceEvidenceId ?? ""}
                      maxLength={128}
                      onChange={(value) =>
                        changeAssertion({ sourceEvidenceId: value || null })
                      }
                    />
                    {sources.length ? (
                      <div className="space-y-2">
                        <label
                          htmlFor="catalogue-source-choice"
                          className="block font-medium"
                        >
                          Choose a recent evidence reference
                        </label>
                        <select
                          id="catalogue-source-choice"
                          className={inputClass}
                          value={
                            sources.some(
                              (source) =>
                                source.id === assertion.sourceEvidenceId,
                            )
                              ? (assertion.sourceEvidenceId ?? "")
                              : ""
                          }
                          onChange={(event) => {
                            if (event.target.value)
                              changeAssertion({
                                sourceEvidenceId: event.target.value,
                              });
                          }}
                        >
                          <option value="">
                            Choose a reference, or enter one above
                          </option>
                          {sources.map((source) => (
                            <option key={source.id} value={source.id}>
                              {source.source} — {source.serviceType} —{" "}
                              {source.geography ?? "No geographic scope"}
                            </option>
                          ))}
                        </select>
                        <p className="text-sm">
                          Up to 50 recent references are shown. A reviewer must
                          check that the source supports this exact feature,
                          service and setting.
                        </p>
                      </div>
                    ) : (
                      <p>
                        No recent evidence references are listed. You can save
                        this claim as incomplete while obtaining a reference.
                      </p>
                    )}
                  </>
                ) : null}
                <DateField
                  id="catalogue-feature-asserted"
                  label="Feature last checked"
                  value={assertion.assertedAt}
                  onChange={(assertedAt) => changeAssertion({ assertedAt })}
                />
                <DateField
                  id="catalogue-feature-valid"
                  label="Feature claim valid from"
                  value={assertion.validFrom}
                  onChange={(validFrom) => changeAssertion({ validFrom })}
                />
                <DateField
                  id="catalogue-feature-expiry"
                  label="Feature claim expires"
                  value={assertion.expiresAt}
                  onChange={(expiresAt) => changeAssertion({ expiresAt })}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    changeCoverage({
                      assertions: coverage.assertions.filter(
                        (_, i) => i !== featureIndex,
                      ),
                    });
                    moveAssertion(Math.max(0, featureIndex - 1));
                  }}
                >
                  Remove this feature from the private draft
                </Button>
              </>
            ) : (
              <p>No features have been added for this setting.</p>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={coverage.assertions.length >= 200}
              onClick={() => {
                changeCoverage({
                  assertions: [...coverage.assertions, newAssertion()],
                });
                moveAssertion(coverage.assertions.length);
              }}
            >
              Add a feature
            </Button>
          </section>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onChange({
                ...content,
                coverages: content.coverages.filter((_, i) => i !== index),
              });
              moveCoverage(Math.max(0, index - 1));
            }}
          >
            Remove this area from the private draft
          </Button>
        </>
      ) : (
        <p>No service area has been added yet.</p>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={content.coverages.length >= 1000}
        onClick={() => {
          onChange({
            ...content,
            coverages: [...content.coverages, newCoverage()],
          });
          moveCoverage(content.coverages.length);
        }}
      >
        Add a service area
      </Button>
    </section>
  );
}

/** All proposed public facts remain inspectable without an unbounded DOM. */
function PublicPreview({
  content,
  title,
  id,
}: {
  content: z.infer<typeof previewContentSchema>;
  title: string;
  id: string;
}) {
  const [area, setArea] = useState(0);
  const [featurePage, setFeaturePage] = useState(0);
  const index = Math.min(area, Math.max(0, content.coverages.length - 1));
  const coverage = content.coverages[index];
  const heading = useRef<HTMLHeadingElement>(null);
  const features =
    coverage?.assertions.slice(featurePage * 10, featurePage * 10 + 10) ?? [];
  function move(next: number) {
    setArea(next);
    setFeaturePage(0);
    requestAnimationFrame(() => heading.current?.focus());
  }
  return (
    <section aria-labelledby={`${id}-heading`} className={boxClass}>
      <h3
        id={`${id}-heading`}
        ref={heading}
        tabIndex={-1}
        className="text-xl font-semibold outline-none"
      >
        {title}
      </h3>
      <dl className="space-y-3">
        {content.organisationName ? (
          <div>
            <dt className="font-medium">Provider</dt>
            <dd>{content.organisationName}</dd>
          </div>
        ) : null}
        <div>
          <dt className="font-medium">Service title</dt>
          <dd>{content.title || "Not yet supplied"}</dd>
        </div>
        <div>
          <dt className="font-medium">Service description</dt>
          <dd className="whitespace-pre-wrap">
            {content.description || "Not yet supplied"}
          </dd>
        </div>
        <div>
          <dt className="font-medium">Support type</dt>
          <dd>{content.serviceTypeLabel || "Not yet supplied"}</dd>
        </div>
        <div>
          <dt className="font-medium">Availability</dt>
          <dd>Not confirmed</dd>
        </div>
      </dl>
      {coverage ? (
        <>
          <nav
            aria-label={`${title} area pages`}
            className="flex flex-wrap items-center gap-3"
          >
            <Button
              type="button"
              variant="outline"
              disabled={index === 0}
              onClick={() => move(index - 1)}
            >
              Previous preview area
            </Button>
            <span>
              Area {index + 1} of {content.coverages.length}
            </span>
            <Button
              type="button"
              variant="outline"
              disabled={index + 1 >= content.coverages.length}
              onClick={() => move(index + 1)}
            >
              Next preview area
            </Button>
          </nav>
          <dl className="space-y-2">
            <div>
              <dt className="font-medium">Declared locality</dt>
              <dd>
                {coverage.suburb || "Not yet supplied"}
                {coverage.state ? `, ${coverage.state}` : ""}
              </dd>
            </div>
            <div>
              <dt className="font-medium">Service setting</dt>
              <dd>
                {coverage.scopeLabel || "Not yet supplied"} —{" "}
                {modes[coverage.deliveryMode]}
              </dd>
            </div>
            <div>
              <dt className="font-medium">Area source</dt>
              <dd>{coverage.sourceLabel || "Not yet supplied"}</dd>
            </div>
            <div>
              <dt className="font-medium">Area dates</dt>
              <dd>
                Checked: {displayDate(coverage.assertedAt)}. Valid from:{" "}
                {displayDate(coverage.validFrom)}. Expires:{" "}
                {displayDate(coverage.expiresAt)}.
              </dd>
            </div>
          </dl>
          <h4 className="font-semibold">Access and communication claims</h4>
          {features.length ? (
            <ul className="space-y-3">
              {features.map((feature, offset) => (
                <li
                  key={`${feature.kind}-${feature.featureKey}-${offset}`}
                  className="space-y-1 rounded border border-border p-3"
                >
                  <p className="font-medium">
                    {feature.label || feature.featureKey || "Unnamed feature"}
                  </p>
                  <p>
                    {feature.kind === "ACCESS" ? "Access" : "Communication"};
                    search term: {feature.featureKey || "Not yet supplied"}.
                  </p>
                  <p>
                    {feature.value === "SUPPORTED"
                      ? "Supported in this setting"
                      : feature.value === "NOT_SUPPORTED"
                        ? "Not supported in this setting"
                        : "Unknown"}
                    .{" "}
                    {feature.basis === "EVIDENCE_REVIEWED"
                      ? "Evidence scope review required"
                      : "Provider declared"}
                    .
                  </p>
                  <p>
                    Checked: {displayDate(feature.assertedAt)}. Valid from:{" "}
                    {displayDate(feature.validFrom)}. Expires:{" "}
                    {displayDate(feature.expiresAt)}.
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p>No feature claims are recorded.</p>
          )}
          {coverage.assertions.length > 10 ? (
            <nav
              aria-label={`${title} feature pages`}
              className="flex flex-wrap items-center gap-3"
            >
              <Button
                type="button"
                variant="outline"
                disabled={featurePage === 0}
                onClick={() => setFeaturePage((previous) => previous - 1)}
              >
                Previous preview features
              </Button>
              <span>
                Features {featurePage * 10 + 1}–
                {Math.min(featurePage * 10 + 10, coverage.assertions.length)} of{" "}
                {coverage.assertions.length}
              </span>
              <Button
                type="button"
                variant="outline"
                disabled={(featurePage + 1) * 10 >= coverage.assertions.length}
                onClick={() => setFeaturePage((previous) => previous + 1)}
              >
                Next preview features
              </Button>
            </nav>
          ) : null}
        </>
      ) : (
        <p>No service areas are recorded.</p>
      )}
      <p className="text-sm">
        Claims describe this service setting. Publication does not confirm
        capacity, suitability or a booking.
      </p>
    </section>
  );
}

function readableError(status: number, code: unknown) {
  if (status === 401)
    return "Your session needs sign-in. Keep this tab open to preserve your changes, sign in in another tab, then retry.";
  if (status === 403)
    return "Your current account does not have permission for this catalogue action. Your text is still here.";
  if (status === 404)
    return "This service is unavailable to your current account. Your text is still here.";
  if (status === 409)
    return "This catalogue record or reviewed preview changed. Your edits are still here. Save a copy of any unsaved text, then reload the current record and review the change before trying again.";
  if (status === 429)
    return "Please wait a moment, then retry. Your changes are still here.";
  if (status === 503)
    return "Catalogue management is unavailable at the moment. Your changes are still here; please retry later.";
  if (code === "ORIGIN_DENIED")
    return "This address cannot submit catalogue changes. Keep this tab open and ask MapAble for help.";
  return "The action could not be confirmed. Check the fields and retry with the same details; the same save reference will be used.";
}

export function LocalCatalogueManagement({
  mode,
}: {
  mode: "provider" | "reviewer";
}) {
  const base =
    mode === "provider"
      ? "/api/provider/local-catalogue"
      : "/api/admin/local-catalogue";
  const [organisations, setOrganisations] = useState<
    z.infer<typeof organisationSchema>[]
  >([]);
  const [organisationId, setOrganisationId] = useState("");
  const [organisationPage, setOrganisationPage] = useState(0);
  const [organisationCursors, setOrganisationCursors] = useState<
    (string | undefined)[]
  >([undefined]);
  const [organisationNext, setOrganisationNext] = useState<string | null>(null);
  const [inventory, setInventory] = useState<z.infer<
    typeof inventorySchema
  > | null>(null);
  const [page, setPage] = useState(0);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [statusFilter, setStatusFilter] = useState("");
  const [appliedStatusFilter, setAppliedStatusFilter] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [content, setContent] = useState<LocalCatalogueDraftContentV2 | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [commandBusy, setCommandBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [providerAuthorised, setProviderAuthorised] = useState(false);
  const [grantUntil, setGrantUntil] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [stopReason, setStopReason] = useState("");
  const [outcome, setOutcome] = useState<
    "APPROVED" | "CHANGES_REQUESTED" | "REJECTED"
  >("CHANGES_REQUESTED");
  const [evidenceReviewed, setEvidenceReviewed] = useState<string[]>([]);
  const [evidencePage, setEvidencePage] = useState(0);
  const [decisionReviewed, setDecisionReviewed] = useState(false);
  const requestSequence = useRef(0);
  const inFlight = useRef(false);
  const retryKeys = useRef(new Map<string, string>());
  const errorRef = useRef<HTMLDivElement>(null);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const inventoryHeading = useRef<HTMLHeadingElement>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const isBusy = busy || commandBusy;
  const dirty = Boolean(
    content &&
    detail &&
    JSON.stringify(content) !== JSON.stringify(detail.content),
  );

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`${base}/organisations`, {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(readableError(response.status, null));
        const body = organisationsSchema.parse(await response.json());
        if (controller.signal.aborted) return;
        setOrganisations(body.organisations);
        setOrganisationNext(body.hasMore ? body.nextCursor : null);
        if (body.organisations.length === 1 && !body.hasMore)
          setOrganisationId(body.organisations[0].id);
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "We could not load your provider organisations.",
          );
      }
    })();
    return () => {
      controller.abort();
      requestSequence.current += 1;
    };
  }, [base]);

  async function loadOrganisationPage(targetPage: number, cursor?: string) {
    if (dirty) {
      setError(
        "Save your private draft before changing provider organisation, or explicitly discard unsaved edits.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "20" });
      if (cursor) params.set("cursor", cursor);
      const response = await fetch(`${base}/organisations?${params}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error(readableError(response.status, null));
      const body = organisationsSchema.parse(await response.json());
      setOrganisationId("");
      setOrganisations(body.organisations);
      setOrganisationPage(targetPage);
      setOrganisationCursors((previous) => [
        ...previous.slice(0, targetPage),
        cursor,
      ]);
      setOrganisationNext(body.hasMore ? body.nextCursor : null);
      requestAnimationFrame(() =>
        document.getElementById("catalogue-organisation")?.focus(),
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "We could not load provider organisations.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function loadInventory(
    org: string,
    targetPage = 0,
    cursor?: string,
    filter = appliedStatusFilter,
  ) {
    if (!org) return;
    const sequence = ++requestSequence.current;
    setBusy(true);
    setError("");
    try {
      const params = new URLSearchParams({ organisationId: org, limit: "20" });
      if (cursor) params.set("cursor", cursor);
      if (filter) params.set("status", filter);
      const response = await fetch(`${base}?${params}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error(readableError(response.status, null));
      const body = inventorySchema.parse(await response.json());
      if (sequence !== requestSequence.current) return;
      setInventory(body);
      setAppliedStatusFilter(filter);
      setPage(targetPage);
      setCursors((previous) => [...previous.slice(0, targetPage), cursor]);
      requestAnimationFrame(() => inventoryHeading.current?.focus());
    } catch (cause) {
      if (sequence === requestSequence.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "We could not load the catalogue page.",
        );
    } finally {
      if (sequence === requestSequence.current) setBusy(false);
    }
  }
  useEffect(() => {
    setInventory(null);
    setDetail(null);
    setContent(null);
    setPage(0);
    setCursors([undefined]);
    setStatusFilter("");
    setAppliedStatusFilter("");
    if (organisationId) void loadInventory(organisationId, 0, undefined, "");
    // The organisation choice owns this reset; filters have an explicit submit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organisationId]);

  async function loadDetail(offeringId: string, discard = false) {
    if (dirty && !discard) {
      setError(
        "You have unsaved changes. Save your private draft before opening another service, or choose Discard unsaved edits and reload.",
      );
      return;
    }
    const sequence = ++requestSequence.current;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `${base}/${encodeURIComponent(offeringId)}?organisationId=${encodeURIComponent(organisationId)}`,
        { credentials: "same-origin", cache: "no-store" },
      );
      if (!response.ok) throw new Error(readableError(response.status, null));
      const body = detailSchema.parse(await response.json());
      if (sequence !== requestSequence.current) return;
      setDetail(body);
      setContent(body.content);
      setProviderAuthorised(false);
      setDecisionReviewed(false);
      setEvidenceReviewed([]);
      setEvidencePage(0);
      setPreviewOpen(false);
      setReason("");
      setStopReason("");
      requestAnimationFrame(() => editorHeading.current?.focus());
    } catch (cause) {
      if (sequence === requestSequence.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "We could not load this service.",
        );
    } finally {
      if (sequence === requestSequence.current) setBusy(false);
    }
  }
  function edit(next: LocalCatalogueDraftContentV2) {
    setContent(next);
    setProviderAuthorised(false);
    setPreviewOpen(false);
    setMessage("");
  }
  async function command(
    operation: string,
    body: Record<string, unknown>,
    success: string,
  ) {
    if (inFlight.current || !detail) return;
    const offeringId = detail.offeringId;
    const unsavedDraft = dirty && operation !== "draft" ? content : null;
    const fingerprint = JSON.stringify({ operation, body });
    let key = retryKeys.current.get(fingerprint);
    if (!key) {
      key = crypto.randomUUID();
      retryKeys.current.set(fingerprint, key);
    }
    inFlight.current = true;
    setCommandBusy(true);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`${base}/${operation}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, idempotencyKey: key }),
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const code =
          result && typeof result === "object" && "code" in result
            ? result.code
            : null;
        throw new Error(readableError(response.status, code));
      }
      setMessage(
        unsavedDraft
          ? `${success} Your unsaved private edits remain in this tab.`
          : success,
      );
      await loadDetail(offeringId, true);
      if (unsavedDraft) setContent(unsavedDraft);
      // Refresh just the bounded owner page after a mutation; preserve its cursor.
      await loadInventory(organisationId, page, cursors[page]);
      requestAnimationFrame(() => editorHeading.current?.focus());
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "We could not confirm the action. Retry with the same details.",
      );
    } finally {
      inFlight.current = false;
      setCommandBusy(false);
      setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || !content) return;
    const parsed = localCatalogueDraftContentV2Schema.safeParse(content);
    if (!parsed.success) {
      setError(
        "Check the field lengths and date formats. Incomplete fields can remain blank when saving a private draft.",
      );
      return;
    }
    void command(
      "draft",
      {
        offeringId: detail.offeringId,
        expectedDraftVersion: detail.draftVersion,
        sourceOfferingUpdatedAt: detail.sourceOfferingUpdatedAt,
        content: parsed.data,
      },
      "Private catalogue draft saved. It has not changed the public listing.",
    );
  }
  function submitPublication() {
    if (
      !detail ||
      dirty ||
      !detail.preview.valid ||
      !providerAuthorised ||
      !grantUntil
    )
      return;
    const now = new Date();
    const maximum = new Date(now.getTime() + 365 * 24 * 60 * 60_000);
    if (new Date(grantUntil) <= now || new Date(grantUntil) > maximum) {
      setError(
        "Permission to publish must end in the future, within 365 days. Update the permission expiry field before submitting.",
      );
      return;
    }
    void command(
      "submit",
      {
        offeringId: detail.offeringId,
        expectedSourceUpdatedAt: detail.sourceOfferingUpdatedAt,
        expectedEntryVersion: detail.entryVersion,
        expectedDraftVersion: detail.draftVersion,
        reviewedPublicContentHash: detail.preview.publicContentHash,
        providerAuthorised: true,
        termsVersion: detail.termsVersion,
        validUntil: grantUntil,
      },
      "Publication permission and the proposed revision were saved for operator review. Approval is still required before this revision can be public.",
    );
  }
  const pendingEvidence =
    detail?.pendingGrant?.assertions.filter(
      (assertion) => assertion.basis === "EVIDENCE_REVIEWED",
    ) ?? [];
  const allEvidenceReviewed = pendingEvidence.every((assertion) =>
    evidenceReviewed.includes(assertion.id),
  );

  return (
    // Enabling a catalogue command must restore full contrast immediately.
    // The shared button's transition-all would otherwise animate disabled opacity.
    <div className="min-w-0 space-y-6 break-words [&_button]:min-h-11 [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:text-left [&_button]:transition-none">
      <p>
        {mode === "provider"
          ? "Prepare and save catalogue details privately, review the public preview, then give permission for a specific revision to be reviewed for publication."
          : "Review the exact provider-authorised revision, its service settings and supporting evidence before making a publication decision."}{" "}
        Availability remains unconfirmed. Participant Care drafts are not part
        of this console.
      </p>
      <p role="status" aria-live="polite">
        {isBusy ? "Loading or saving catalogue information…" : message}
      </p>
      {error ? (
        <div
          ref={errorRef}
          tabIndex={-1}
          role="alert"
          className="space-y-3 rounded-lg border border-destructive/50 p-4 outline-none"
        >
          <p>{error}</p>
          {detail ? (
            <Button
              type="button"
              variant="outline"
              disabled={isBusy}
              onClick={() => void loadDetail(detail.offeringId, true)}
            >
              Discard unsaved edits and reload
            </Button>
          ) : null}
          <a
            className="inline-flex min-h-11 items-center font-medium underline"
            href="/login"
            target="_blank"
            rel="noopener noreferrer"
          >
            Sign in (opens a new tab)
          </a>
        </div>
      ) : null}
      <div className="space-y-2">
        <label htmlFor="catalogue-organisation" className="block font-medium">
          Provider organisation
        </label>
        <select
          id="catalogue-organisation"
          className={inputClass}
          value={organisationId}
          disabled={isBusy}
          onChange={(event) => {
            if (dirty) {
              setError(
                "Save your private draft before changing provider organisation, or explicitly discard unsaved edits.",
              );
              return;
            }
            setStatusFilter("");
            setOrganisationId(event.target.value);
          }}
        >
          <option value="">Choose an authorised organisation</option>
          {organisations.map((org) => (
            <option key={org.id} value={org.id}>
              {org.name}
            </option>
          ))}
        </select>
        {!organisations.length && !error ? (
          <p>No provider organisations are available to this account.</p>
        ) : null}
      </div>
      {organisationPage > 0 || organisationNext ? (
        <nav
          aria-label="Provider organisation pages"
          className="flex flex-wrap items-center gap-3"
        >
          <Button
            type="button"
            variant="outline"
            disabled={isBusy || organisationPage === 0}
            onClick={() =>
              void loadOrganisationPage(
                organisationPage - 1,
                organisationCursors[organisationPage - 1],
              )
            }
          >
            Previous organisations
          </Button>
          <span>Organisation page {organisationPage + 1}</span>
          <Button
            type="button"
            variant="outline"
            disabled={isBusy || !organisationNext}
            onClick={() =>
              void loadOrganisationPage(
                organisationPage + 1,
                organisationNext ?? undefined,
              )
            }
          >
            Next organisations
          </Button>
        </nav>
      ) : null}
      {organisationId ? (
        <section
          aria-labelledby="catalogue-inventory-heading"
          className={boxClass}
        >
          <h2
            id="catalogue-inventory-heading"
            ref={inventoryHeading}
            tabIndex={-1}
            className="text-2xl font-semibold outline-none"
          >
            Catalogue services
          </h2>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void loadInventory(organisationId, 0, undefined, statusFilter);
            }}
          >
            <div className="w-full min-w-0 space-y-2 sm:w-auto sm:flex-1">
              <label
                htmlFor="catalogue-status-filter"
                className="block font-medium"
              >
                Publication state filter
              </label>
              <select
                id="catalogue-status-filter"
                className={inputClass}
                aria-describedby="catalogue-filter-help"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="">All services</option>
                {Object.entries(visibilityLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" disabled={isBusy}>
              Apply catalogue filter
            </Button>
          </form>
          <p id="catalogue-filter-help">
            Results filter:{" "}
            {visibilityLabels[appliedStatusFilter] ?? "All services"}.
            {statusFilter !== appliedStatusFilter
              ? " Choose Apply catalogue filter to update these results."
              : ""}
          </p>
          {inventory ? (
            <>
              <p>
                {inventory.offerings.length} services shown on page {page + 1}.
              </p>
              {inventory.offerings.length ? (
                <ul
                  aria-label="Provider catalogue services"
                  className="space-y-3"
                >
                  {inventory.offerings.map((item) => (
                    <li
                      key={item.offeringId}
                      className="space-y-2 rounded-lg border border-border p-4"
                    >
                      <h3 className="text-lg font-semibold">{item.title}</h3>
                      <p>
                        Publication state:{" "}
                        {visibilityLabels[item.status] ?? "Not public"}.
                      </p>
                      <p>
                        Private draft:{" "}
                        {item.draftVersion > 0
                          ? `saved version ${item.draftVersion}`
                          : "not yet saved"}
                        .
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void loadDetail(item.offeringId)}
                        aria-label={`${mode === "provider" ? "Edit" : "Review"} catalogue details for ${item.title}`}
                      >
                        {mode === "provider"
                          ? "Edit catalogue details"
                          : "Review catalogue details"}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No services match this catalogue filter.</p>
              )}
              <nav
                aria-label="Catalogue service pages"
                className="flex flex-wrap items-center gap-3"
              >
                <Button
                  type="button"
                  variant="outline"
                  disabled={isBusy || page === 0}
                  onClick={() =>
                    void loadInventory(
                      organisationId,
                      page - 1,
                      cursors[page - 1],
                    )
                  }
                >
                  Previous catalogue page
                </Button>
                <span>Page {page + 1}</span>
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    isBusy || !inventory.hasMore || !inventory.nextCursor
                  }
                  onClick={() =>
                    void loadInventory(
                      organisationId,
                      page + 1,
                      inventory.nextCursor ?? undefined,
                    )
                  }
                >
                  Next catalogue page
                </Button>
              </nav>
            </>
          ) : null}
        </section>
      ) : null}
      {detail && content ? (
        <section
          aria-labelledby="catalogue-editor-heading"
          className="space-y-6"
        >
          <h2
            id="catalogue-editor-heading"
            ref={editorHeading}
            tabIndex={-1}
            className="text-2xl font-semibold outline-none"
          >
            {mode === "provider" ? "Manage" : "Review"}{" "}
            {detail.preview.content.title || "this service"}
          </h2>
          <dl className={boxClass}>
            <div>
              <dt className="font-semibold">Publication state</dt>
              <dd>{visibilityLabels[detail.status] ?? "Not public"}</dd>
            </div>
            <div>
              <dt className="font-semibold">Current discovery visibility</dt>
              <dd>
                {detail.publicationVisibility?.visible
                  ? "Eligible for public discovery at the most recent check."
                  : "Not confirmed as currently discoverable."}
                {detail.publicationVisibility?.reasons.length ? (
                  <ul className="list-disc pl-5">
                    {detail.publicationVisibility.reasons.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                ) : null}
                {detail.publicationVisibility?.permissionExpiresAt ? (
                  <p>
                    Publication permission expires{" "}
                    {displayDate(
                      detail.publicationVisibility.permissionExpiresAt,
                    )}
                    .
                  </p>
                ) : null}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Proposed revision review</dt>
              <dd>
                {detail.pendingGrant
                  ? detail.pendingGrant.reviewStatus === "CHANGES_REQUESTED"
                    ? "Changes have been requested for the submitted revision."
                    : detail.pendingGrant.reviewStatus === "REJECTED"
                      ? "The submitted revision was rejected."
                      : "A provider-authorised revision is awaiting review."
                  : "No provider-authorised revision is waiting for review."}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Evidence freshness</dt>
              <dd>
                {evidenceState(
                  mode === "reviewer" && detail.pendingGrant
                    ? detail.pendingGrant.content
                    : content,
                )}
              </dd>
            </div>
          </dl>
          {detail.currentPublic ? (
            <PublicPreview
              key={`current-${detail.currentPublic.revisionId}`}
              id="catalogue-current"
              title="Current approved version"
              content={detail.currentPublic.content}
            />
          ) : (
            <p>
              No current approved public revision is recorded. Permission,
              source validity and current visibility still control discovery.
            </p>
          )}
          {mode === "provider" ? (
            <>
              <form onSubmit={save} className={boxClass} aria-busy={isBusy}>
                <h3 className="text-xl font-semibold">
                  Private catalogue draft
                </h3>
                <p>
                  Save incomplete work and return later. Saving this draft does
                  not publish it. Unsaved edits stay only in this tab.
                </p>
                <fieldset className="min-w-0 space-y-5" disabled={isBusy}>
                  <legend className="sr-only">Draft service information</legend>
                  <TextField
                    id="catalogue-title"
                    label="Service title"
                    value={content.title}
                    maxLength={120}
                    onChange={(title) => edit({ ...content, title })}
                  />
                  <div className="space-y-2">
                    <label
                      htmlFor="catalogue-description"
                      className="block font-medium"
                    >
                      Public service description
                    </label>
                    <textarea
                      id="catalogue-description"
                      className={inputClass}
                      value={content.description}
                      maxLength={2000}
                      rows={6}
                      onChange={(event) =>
                        edit({ ...content, description: event.target.value })
                      }
                    />
                  </div>
                  <TextField
                    id="catalogue-type"
                    label="Support type"
                    value={content.serviceTypeLabel}
                    maxLength={100}
                    onChange={(serviceTypeLabel) =>
                      edit({ ...content, serviceTypeLabel })
                    }
                  />
                  <CoverageEditor
                    content={content}
                    onChange={edit}
                    sources={detail.evidenceSources}
                  />
                  <Button type="submit">Save private catalogue draft</Button>
                </fieldset>
                <p>
                  {dirty
                    ? "There are unsaved changes."
                    : "The displayed draft matches the saved record."}
                </p>
              </form>
              <section
                aria-labelledby="catalogue-publication-heading"
                className={boxClass}
              >
                <h3
                  id="catalogue-publication-heading"
                  ref={previewHeading}
                  tabIndex={-1}
                  className="text-xl font-semibold outline-none"
                >
                  Review publication permission
                </h3>
                <p>
                  Review the exact public text and service settings. Your
                  permission applies to this revision for the dates you choose.
                  Operator approval is a separate step.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isBusy || dirty || detail.draftVersion < 1}
                  onClick={() => {
                    setPreviewOpen(true);
                    setProviderAuthorised(false);
                    requestAnimationFrame(() =>
                      previewHeading.current?.focus(),
                    );
                  }}
                >
                  Review saved public preview
                </Button>
                {dirty ? (
                  <p>Save your draft to generate its current public preview.</p>
                ) : null}
                {previewOpen ? (
                  <>
                    <PublicPreview
                      key={detail.preview.publicContentHash}
                      id="catalogue-proposed"
                      title="Proposed public version"
                      content={detail.preview.content}
                    />
                    {!detail.preview.valid ? (
                      <div role="status">
                        <p>
                          Complete these items before submitting for review:
                        </p>
                        <ul className="list-disc pl-5">
                          {detail.preview.errors.map((item, index) => (
                            <li key={index}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <DateField
                      id="catalogue-grant-until"
                      label="Permission to publish expires"
                      value={grantUntil}
                      onChange={(value) => {
                        setGrantUntil(value);
                        setProviderAuthorised(false);
                      }}
                    />
                    <p>
                      Permission must have a finite end date, no more than 365
                      days away. Feature and area evidence can expire sooner.
                    </p>
                    <label className="flex min-h-11 items-start gap-3 rounded border border-border p-3">
                      <input
                        type="checkbox"
                        className="mt-1 h-5 w-5 shrink-0"
                        checked={providerAuthorised}
                        disabled={isBusy || !detail.preview.valid}
                        onChange={(event) =>
                          setProviderAuthorised(event.target.checked)
                        }
                      />
                      <span>
                        I am authorised by this provider to permit publication
                        of this exact preview. I have reviewed all service
                        settings and public claims. This permission does not
                        authorise sharing participant information.
                      </span>
                    </label>
                    <Button
                      type="button"
                      disabled={
                        isBusy ||
                        dirty ||
                        !detail.preview.valid ||
                        !providerAuthorised ||
                        !grantUntil
                      }
                      onClick={submitPublication}
                    >
                      Submit permission and revision for review
                    </Button>
                  </>
                ) : null}
              </section>
            </>
          ) : detail.pendingGrant ? (
            <section
              aria-labelledby="catalogue-review-heading"
              className={boxClass}
            >
              <h3
                id="catalogue-review-heading"
                className="text-xl font-semibold"
              >
                Operator publication review
              </h3>
              <PublicPreview
                key={detail.pendingGrant.id}
                id="catalogue-submitted"
                title="Provider-authorised proposed version"
                content={detail.pendingGrant.content}
              />
              <p>
                Provider permission ends{" "}
                {displayDate(detail.pendingGrant.validUntil)}.
              </p>
              <details>
                <summary className="min-h-11 cursor-pointer py-3 font-medium">
                  Exact review reference
                </summary>
                <dl className="space-y-2 break-all">
                  <div>
                    <dt>Revision</dt>
                    <dd>{detail.pendingGrant.revisionId}</dd>
                  </div>
                  <div>
                    <dt>Content reference</dt>
                    <dd>{detail.pendingGrant.publicContentHash}</dd>
                  </div>
                  <div>
                    <dt>Current publication version</dt>
                    <dd>{detail.entryVersion}</dd>
                  </div>
                </dl>
              </details>
              {pendingEvidence.length ? (
                <fieldset className="min-w-0 space-y-3" disabled={isBusy}>
                  <legend className="font-semibold">
                    Evidence and service-setting associations
                  </legend>
                  <p>
                    For each claim, confirm that the source supports this exact
                    organisation, service, setting and feature, with current
                    permitted public use. A general verification badge is
                    insufficient.
                  </p>
                  {pendingEvidence
                    .slice(evidencePage * 10, evidencePage * 10 + 10)
                    .map((assertion) => (
                      <div
                        key={assertion.id}
                        className="space-y-2 rounded border border-border p-3"
                      >
                        <p className="font-medium">
                          {assertion.kind === "ACCESS"
                            ? "Access"
                            : "Communication"}
                          : {assertion.featureKey}
                        </p>
                        <p>
                          Service setting:{" "}
                          {assertion.scopeLabel ?? assertion.coverageId}
                          {assertion.suburb ? ` — ${assertion.suburb}` : ""}
                          {assertion.state ? `, ${assertion.state}` : ""}.
                        </p>
                        <p>
                          Evidence reference:{" "}
                          {assertion.sourceEvidenceId ?? "Missing"}
                        </p>
                        {assertion.source ? (
                          <dl className="space-y-1">
                            <div>
                              <dt>Source</dt>
                              <dd>{assertion.source.source}</dd>
                            </div>
                            <div>
                              <dt>Service and geography</dt>
                              <dd>
                                {assertion.source.serviceType};{" "}
                                {assertion.source.geography ?? "Not specified"}
                              </dd>
                            </div>
                            <div>
                              <dt>Source status and permitted purposes</dt>
                              <dd>
                                {assertion.source.status};{" "}
                                {assertion.source.permittedPurposes.join(
                                  ", ",
                                ) || "None"}
                              </dd>
                            </div>
                            <div>
                              <dt>Source dates</dt>
                              <dd>
                                Valid from{" "}
                                {displayDate(assertion.source.effectiveAt)};
                                expires{" "}
                                {displayDate(assertion.source.expiresAt)}
                              </dd>
                            </div>
                            <div>
                              <dt>Recorded source capabilities</dt>
                              <dd>
                                {[
                                  assertion.source.capability,
                                  ...(assertion.source.communicationSupport ??
                                    []),
                                  ...(assertion.source.mobilityFeatures ?? []),
                                ]
                                  .filter(Boolean)
                                  .join(", ") || "None recorded"}
                              </dd>
                            </div>
                            <div>
                              <dt>Source restrictions</dt>
                              <dd>
                                {assertion.source.revoked ? "Revoked. " : ""}
                                {assertion.source.disputed ? "Disputed. " : ""}
                                {!assertion.source.revoked &&
                                !assertion.source.disputed
                                  ? "No revocation or dispute recorded."
                                  : ""}
                              </dd>
                            </div>
                          </dl>
                        ) : (
                          <p>
                            Source details must be verified in the authorised
                            evidence record before approving this association.
                          </p>
                        )}
                        <label className="flex min-h-11 items-start gap-3 py-3">
                          <input
                            className="mt-1 h-5 w-5 shrink-0"
                            type="checkbox"
                            checked={evidenceReviewed.includes(assertion.id)}
                            onChange={(event) => {
                              setEvidenceReviewed((previous) =>
                                event.target.checked
                                  ? [...previous, assertion.id]
                                  : previous.filter(
                                      (id) => id !== assertion.id,
                                    ),
                              );
                              setDecisionReviewed(false);
                            }}
                          />
                          <span>
                            I have checked the source and exact scope for{" "}
                            {assertion.featureKey} in setting{" "}
                            {assertion.scopeLabel ?? assertion.coverageId}.
                          </span>
                        </label>
                      </div>
                    ))}
                  <nav
                    aria-label="Evidence review pages"
                    className="flex flex-wrap items-center gap-3"
                  >
                    <Button
                      type="button"
                      variant="outline"
                      disabled={evidencePage === 0}
                      onClick={() =>
                        setEvidencePage((previous) => previous - 1)
                      }
                    >
                      Previous evidence claims
                    </Button>
                    <span>
                      {evidenceReviewed.length} of {pendingEvidence.length}{" "}
                      claims checked
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={
                        (evidencePage + 1) * 10 >= pendingEvidence.length
                      }
                      onClick={() =>
                        setEvidencePage((previous) => previous + 1)
                      }
                    >
                      Next evidence claims
                    </Button>
                  </nav>
                </fieldset>
              ) : (
                <p>
                  This revision has no claims requesting evidence-reviewed
                  status.
                </p>
              )}
              <div className="space-y-2">
                <label
                  htmlFor="catalogue-review-outcome"
                  className="block font-medium"
                >
                  Review decision
                </label>
                <select
                  id="catalogue-review-outcome"
                  className={inputClass}
                  value={outcome}
                  disabled={isBusy}
                  onChange={(event) => {
                    setOutcome(event.target.value as typeof outcome);
                    setDecisionReviewed(false);
                  }}
                >
                  <option value="CHANGES_REQUESTED">Request changes</option>
                  <option value="REJECTED">Reject this revision</option>
                  <option value="APPROVED">
                    Approve this revision for publication
                  </option>
                </select>
              </div>
              <div className="space-y-2">
                <label
                  htmlFor="catalogue-review-reason"
                  className="block font-medium"
                >
                  Reason for this review decision
                </label>
                <textarea
                  id="catalogue-review-reason"
                  className={inputClass}
                  rows={4}
                  maxLength={2000}
                  value={reason}
                  disabled={isBusy}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setDecisionReviewed(false);
                  }}
                />
              </div>
              <label className="flex min-h-11 items-start gap-3 rounded border border-border p-3">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5 shrink-0"
                  checked={decisionReviewed}
                  disabled={isBusy}
                  onChange={(event) =>
                    setDecisionReviewed(event.target.checked)
                  }
                />
                <span>
                  I have reviewed this exact revision, its provider permission
                  and this decision.
                </span>
              </label>
              <Button
                type="button"
                disabled={
                  isBusy ||
                  !decisionReviewed ||
                  !reason.trim() ||
                  (outcome === "APPROVED" && !allEvidenceReviewed)
                }
                onClick={() => {
                  if (!detail.pendingGrant) return;
                  void command(
                    "decision",
                    {
                      revisionId: detail.pendingGrant.revisionId,
                      grantId: detail.pendingGrant.id,
                      expectedEntryVersion: detail.entryVersion,
                      reviewedPublicContentHash:
                        detail.pendingGrant.publicContentHash,
                      outcome,
                      reason: reason.trim(),
                      reviewedEvidenceAssertionIds: evidenceReviewed,
                    },
                    outcome === "APPROVED"
                      ? "Publication review approved. Current permission, evidence and visibility still determine whether the listing appears."
                      : "The review decision was recorded.",
                  );
                }}
              >
                Record publication decision
              </Button>
            </section>
          ) : (
            <p>There is no submitted provider-authorised revision to review.</p>
          )}
          <section
            aria-labelledby="catalogue-stop-heading"
            className={boxClass}
          >
            <h3 id="catalogue-stop-heading" className="text-xl font-semibold">
              {mode === "provider"
                ? "Withdraw publication"
                : "Suspend public discovery"}
            </h3>
            <p>
              This stops future discovery and new saves against the listing
              after the change is committed. Existing private Care drafts remain
              available to their owners and authorised MapAble staff. It does
              not cancel a booking.
            </p>
            <div className="space-y-2">
              <label
                htmlFor="catalogue-stop-reason"
                className="block font-medium"
              >
                Reason for {mode === "provider" ? "withdrawal" : "suspension"}
              </label>
              <textarea
                id="catalogue-stop-reason"
                className={inputClass}
                maxLength={2000}
                rows={3}
                value={stopReason}
                disabled={isBusy}
                onChange={(event) => setStopReason(event.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={isBusy || !stopReason.trim()}
              onClick={() =>
                void command(
                  mode === "provider" ? "withdraw" : "suspend",
                  {
                    offeringId: detail.offeringId,
                    expectedEntryVersion: detail.entryVersion,
                    reason: stopReason.trim(),
                  },
                  mode === "provider"
                    ? "Publication permission withdrawn. The listing is no longer eligible for new discovery or saves."
                    : "Public discovery suspended. Existing private drafts remain private and readable.",
                )
              }
            >
              {mode === "provider"
                ? "Withdraw this listing"
                : "Suspend this listing"}
            </Button>
          </section>
        </section>
      ) : null}
    </div>
  );
}
