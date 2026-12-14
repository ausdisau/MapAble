"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  localSearchResponseV2Schema,
  type LocalOfferingV2,
} from "@/lib/local/catalogue-contracts";
import {
  LOCAL_STATES,
  localSearchResponseSchema,
  normaliseLocalValue,
  parseLocalSearchParams,
  type LocalOffering,
} from "@/lib/local/contracts";

type DisplayOffering = LocalOffering | LocalOfferingV2;
const isPersistentOffering = (
  offering: DisplayOffering,
): offering is LocalOfferingV2 => "publication" in offering;

const deliveryLabels = {
  AT_PARTICIPANT: "At the participant’s location",
  AT_PROVIDER: "At the provider’s site",
  REMOTE: "Remote support",
  UNSPECIFIED: "Delivery setting not specified",
} as const;

const inputClass =
  "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const requestTypes = [
  ["other", "Other support"],
  ["personal_care", "Personal care"],
  ["domestic_assistance", "Help at home"],
  ["community_access", "Community activities"],
  ["appointment_support", "Support with appointments"],
  ["employment_support", "Support with work"],
  ["meal_preparation", "Meal preparation"],
  ["therapy_assistance", "Therapy assistance"],
  ["skill_building", "Building skills"],
  ["overnight_support", "Overnight support"],
] as const;

type SearchFields = {
  suburb: string;
  state: string;
  serviceType: string;
  accessFeatures: string;
  communicationCapabilities: string;
  deliveryMode: string;
};

const emptySearch: SearchFields = {
  suburb: "",
  state: "",
  serviceType: "",
  accessFeatures: "",
  communicationCapabilities: "",
  deliveryMode: "",
};

type DraftFields = {
  requestType: string;
  title: string;
  description: string;
};

type SavedDraft = { id: string; title: string };
type SubmissionBlock = { message: string; existingRequestId?: string };

function searchParams(
  fields: SearchFields,
  cursor?: string,
  catalogueMode: "pilot_allowlist" | "persistent" = "pilot_allowlist",
) {
  const params = new URLSearchParams({
    suburb: fields.suburb.trim(),
    limit: "20",
  });
  if (fields.state) params.set("state", fields.state);
  if (fields.serviceType.trim()) {
    params.set("serviceType", fields.serviceType.trim());
  }
  for (const name of ["accessFeatures", "communicationCapabilities"] as const) {
    for (const value of fields[name]
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)) {
      params.append(name, value);
    }
  }
  if (catalogueMode === "persistent") {
    params.set("catalogueVersion", "2");
    if (fields.deliveryMode) params.set("deliveryMode", fields.deliveryMode);
  }
  if (cursor) params.set("cursor", cursor);
  return params;
}

function evidenceText(offering: DisplayOffering) {
  if (isPersistentOffering(offering)) {
    return "Access information applies to the area and delivery setting shown. Each feature has its own evidence status. A provider declaration is not an independent access assessment.";
  }
  if (offering.evidence.status === "expired") {
    return "Supporting information has expired. Check the details with the service before relying on them.";
  }
  if (offering.evidence.status === "unknown") {
    return "Supporting evidence has not been confirmed.";
  }
  return "These details are supplied by the service. They are not an independent access assessment.";
}

function reviewedPayload(
  offering: DisplayOffering,
  search: SearchFields,
  draft: DraftFields,
) {
  const query = parseLocalSearchParams(searchParams(search));
  return {
    ...(isPersistentOffering(offering)
      ? {
          version: 2 as const,
          source: {
            offeringId: offering.offeringId,
            revisionId: offering.publication.revisionId,
            coverageId: offering.matchedCoverage.coverageId,
            publicationVersion: offering.publication.version,
            publicContentHash: offering.publication.publicContentHash,
            reviewToken: offering.reviewToken,
          },
          ...(search.deliveryMode ? { deliveryMode: search.deliveryMode } : {}),
        }
      : {
          offeringId: offering.offeringId,
          offeringUpdatedAt: offering.freshness.updatedAt,
        }),
    suburb: query.suburb,
    ...(query.state ? { state: query.state } : {}),
    searchCriteria: {
      ...(query.serviceType ? { serviceType: query.serviceType } : {}),
      accessFeatures: [...query.accessFeatures].sort(),
      communicationCapabilities: [...query.communicationCapabilities].sort(),
    },
    requestType: draft.requestType,
    title: draft.title.trim(),
    description: draft.description.trim(),
    reviewed: true,
  };
}

function offeringRevision(offering: DisplayOffering) {
  return isPersistentOffering(offering)
    ? `${offering.offeringId}:${offering.publication.revisionId}:${offering.matchedCoverage.coverageId}:${offering.publication.version}`
    : `${offering.offeringId}:${offering.freshness.updatedAt}`;
}

function stablePayloadFingerprint(payload: ReturnType<typeof reviewedPayload>) {
  if ("source" in payload) {
    const { reviewToken: _token, ...reviewedSource } = payload.source;
    return JSON.stringify({ ...payload, source: reviewedSource });
  }
  return JSON.stringify(payload);
}

export function LocalDiscovery({
  requestsEnabled,
  catalogueMode = "pilot_allowlist",
}: {
  requestsEnabled: boolean;
  catalogueMode?: "pilot_allowlist" | "persistent";
}) {
  const [fields, setFields] = useState<SearchFields>(emptySearch);
  const [activeSearch, setActiveSearch] = useState<SearchFields | null>(null);
  const [results, setResults] = useState<DisplayOffering[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCursors, setPageCursors] = useState<(string | undefined)[]>([
    undefined,
  ]);
  const [canSaveRequests, setCanSaveRequests] = useState(requestsEnabled);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [selected, setSelected] = useState<DisplayOffering | null>(null);
  const [draft, setDraft] = useState<DraftFields>({
    requestType: "other",
    title: "",
    description: "",
  });
  const [reviewed, setReviewed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [signInRequired, setSignInRequired] = useState(false);
  const [unavailableRevisions, setUnavailableRevisions] = useState<string[]>(
    [],
  );
  const [submissionBlocks, setSubmissionBlocks] = useState<
    Record<string, SubmissionBlock>
  >({});
  const [saved, setSaved] = useState<SavedDraft | null>(null);
  const searchController = useRef<AbortController | null>(null);
  const searchErrorRef = useRef<HTMLParagraphElement>(null);
  const searchSequence = useRef(0);
  const saveInFlight = useRef(false);
  // Private payload fingerprints and retry keys live only in this mounted page.
  // Returning to the same reviewed payload reuses its key, even after Back/edit.
  const saveKeys = useRef(new Map<string, string>());
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const restoreResultId = useRef<string | null>(null);
  const draftHeading = useRef<HTMLHeadingElement>(null);
  const saveErrorRef = useRef<HTMLDivElement>(null);
  const savedHeading = useRef<HTMLHeadingElement>(null);
  const payload =
    selected && activeSearch
      ? reviewedPayload(selected, activeSearch, draft)
      : null;
  const fingerprint = payload ? stablePayloadFingerprint(payload) : null;
  const submissionBlock = fingerprint
    ? submissionBlocks[fingerprint]
    : undefined;
  const offeringChanged = selected
    ? unavailableRevisions.includes(offeringRevision(selected))
    : false;
  const visibleSaveError =
    saveError ||
    submissionBlock?.message ||
    (offeringChanged
      ? "This service has changed or is no longer listed. Return to the results and search again. Your text will stay here."
      : "");

  useEffect(() => () => searchController.current?.abort(), []);

  useEffect(() => {
    if (searchError) searchErrorRef.current?.focus();
  }, [searchError]);

  useEffect(() => {
    // Focus only after React commits the returned page and attaches its heading.
    // A frame queued from the fetch continuation can run before that commit.
    if (results !== null) resultHeading.current?.focus();
  }, [results]);

  useEffect(() => {
    if (selected) draftHeading.current?.focus();
    else if (restoreResultId.current) {
      (
        document.getElementById(restoreResultId.current) ??
        resultHeading.current
      )?.focus();
      restoreResultId.current = null;
    }
  }, [selected]);

  useEffect(() => {
    if (visibleSaveError) saveErrorRef.current?.focus();
  }, [visibleSaveError]);

  useEffect(() => {
    if (saved) savedHeading.current?.focus();
  }, [saved]);

  async function runSearch(
    search: SearchFields,
    cursor?: string,
    targetPage = 0,
  ) {
    const params = searchParams(search, cursor, catalogueMode);
    try {
      // Validate editable criteria separately: v2 cursors are signed tokens.
      parseLocalSearchParams(searchParams(search));
    } catch {
      setSearchError(
        "Check the area name and optional filters. Enter up to ten access features and ten communication features, separated by commas, with no more than 80 characters in each feature.",
      );
      return;
    }
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    const sequence = ++searchSequence.current;
    setSearching(true);
    setSearchError("");
    if (targetPage === 0 && !cursor) {
      setResults(null);
      setNextCursor(null);
      setActiveSearch({ ...search, suburb: search.suburb.trim() });
    }

    try {
      const response = await fetch(`/api/local/search?${params}`, {
        signal: controller.signal,
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!response.ok) {
        const failure: unknown = await response.json().catch(() => null);
        const code =
          failure && typeof failure === "object" && "code" in failure
            ? failure.code
            : null;
        throw new Error(
          response.status === 429
            ? "RATE_LIMITED"
            : code === "INVALID_LOCAL_CURSOR"
              ? "CURSOR_EXPIRED"
              : "SEARCH_UNAVAILABLE",
        );
      }
      const body: unknown = await response.json();
      const parsed =
        catalogueMode === "persistent"
          ? localSearchResponseV2Schema.parse(body)
          : localSearchResponseSchema.parse(body);
      if (sequence !== searchSequence.current) return;
      setResults(parsed.results);
      setPageIndex(targetPage);
      setPageCursors((previous) => [...previous.slice(0, targetPage), cursor]);
      setNextCursor(parsed.hasMore ? parsed.nextCursor : null);
      setCanSaveRequests(requestsEnabled && parsed.requestsEnabled);
      // Every returned page passed the current authoritative predicates and
      // contains fresh review tokens. Clear only those temporary blocks, even
      // when the renewed result is beyond page one; a new review is still required.
      const refreshedRevisions = new Set(parsed.results.map(offeringRevision));
      setUnavailableRevisions((previous) =>
        previous.filter((revision) => !refreshedRevisions.has(revision)),
      );
    } catch (error) {
      if (controller.signal.aborted || sequence !== searchSequence.current)
        return;
      setSearchError(
        error instanceof Error && error.message === "RATE_LIMITED"
          ? "Please wait a moment, then try your search again."
          : error instanceof Error && error.message === "CURSOR_EXPIRED"
            ? "This results page needs refreshing. Choose Find local services to run your search again. Your required features remain selected."
            : "We could not load local services. Your search details are still here; please try again.",
      );
    } finally {
      if (sequence === searchSequence.current) setSearching(false);
    }
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runSearch(fields);
  }

  function chooseOffering(offering: DisplayOffering) {
    setSelected(offering);
    setDraft((previous) => ({
      requestType: previous.description
        ? previous.requestType
        : requestTypes.some(([value]) => value === offering.serviceType)
          ? offering.serviceType
          : "other",
      title: previous.title || offering.title.slice(0, 200),
      description: previous.description,
    }));
    setReviewed(false);
    setSaveError("");
    setSignInRequired(false);
  }

  function changeDraft(field: keyof DraftFields, value: string) {
    setDraft((previous) => ({ ...previous, [field]: value }));
    setReviewed(false);
    setSaveError("");
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      saveInFlight.current ||
      !selected ||
      !activeSearch ||
      !payload ||
      !fingerprint ||
      !canSaveRequests ||
      !reviewed ||
      offeringChanged ||
      submissionBlock
    )
      return;
    if (draft.title.trim().length < 3 || !draft.description.trim()) {
      setSaveError(
        "Add a title with at least three characters and describe the support you would like before saving.",
      );
      return;
    }
    saveInFlight.current = true;
    setSaving(true);
    setSaveError("");
    setSignInRequired(false);

    try {
      let key = saveKeys.current.get(fingerprint);
      if (!key) {
        key = crypto.randomUUID();
        saveKeys.current.set(fingerprint, key);
      }
      const response = await fetch("/api/local/requests", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          idempotencyKey: key,
        }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (response.status === 401) {
        setSignInRequired(true);
        setSaveError(
          "Sign in to save your private draft. Your text will stay here while you sign in in a new tab.",
        );
        return;
      }
      const code =
        body && typeof body === "object" && "code" in body
          ? body.code
          : undefined;
      if (
        !response.ok &&
        (code === "OFFERING_CHANGED" ||
          code === "OFFERING_UNAVAILABLE" ||
          code === "REVIEW_REFRESH_REQUIRED" ||
          code === "REVIEW_TOKEN_EXPIRED")
      ) {
        setUnavailableRevisions((previous) => [
          ...new Set([...previous, offeringRevision(selected)]),
        ]);
        setReviewed(false);
        setSaveError(
          code === "REVIEW_REFRESH_REQUIRED" || code === "REVIEW_TOKEN_EXPIRED"
            ? "Your catalogue review needs refreshing. Return to the results and search again before reviewing your draft. Your text will stay here."
            : "This service has updated its details. Return to the results and search again before reviewing your draft. Your text will stay here.",
        );
        return;
      }
      if (response.status === 409 && code === "REQUEST_ALREADY_PROGRESSING") {
        const existingRequestId =
          body &&
          typeof body === "object" &&
          "existingRequestId" in body &&
          typeof body.existingRequestId === "string"
            ? body.existingRequestId
            : undefined;
        const message =
          "This request has already moved beyond a draft. Review the existing request in Care before making another arrangement.";
        setSubmissionBlocks((previous) => ({
          ...previous,
          [fingerprint]: { message, existingRequestId },
        }));
        setReviewed(false);
        setSaveError(message);
        return;
      }
      if (response.status === 409 && code === "IDEMPOTENCY_CONFLICT") {
        const message =
          "This save reference conflicts with an earlier request. Review your requests in Care. Change the details only if you intend to prepare a separate draft.";
        setSubmissionBlocks((previous) => ({
          ...previous,
          [fingerprint]: { message },
        }));
        setReviewed(false);
        setSaveError(message);
        return;
      }
      if (response.status === 409) {
        setReviewed(false);
        setSaveError(
          "This draft could not be saved with the previous details. Please review it again before saving.",
        );
        return;
      }
      if (!response.ok) {
        setSaveError(
          code === "ORIGIN_DENIED"
            ? "Saving is unavailable from this address. Your text is still here; keep this tab open and ask MapAble for help."
            : response.status === 403
              ? "This account cannot save this request. Your text is still here; you can return to the search or ask MapAble for help."
              : response.status === 503
                ? "Saving private drafts is currently unavailable. Your text is still here; please try again later."
                : "We could not confirm that your draft was saved. Try again with the same details so we can check the same request.",
        );
        return;
      }
      const request =
        body && typeof body === "object" && "request" in body
          ? body.request
          : null;
      if (
        !request ||
        typeof request !== "object" ||
        !("id" in request) ||
        typeof request.id !== "string" ||
        !("status" in request) ||
        request.status !== "draft"
      ) {
        throw new Error("INVALID_DRAFT_RESPONSE");
      }
      setSaved({ id: request.id, title: draft.title.trim() });
    } catch {
      setSaveError(
        "We could not confirm that your draft was saved. Try again with the same details so we can check the same request.",
      );
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  }

  if (saved) {
    return (
      <Card>
        <CardContent className="space-y-4 pt-6">
          <h2
            ref={savedHeading}
            tabIndex={-1}
            className="text-2xl font-semibold outline-none"
          >
            Your private draft is saved
          </h2>
          <p className="font-medium">{saved.title}</p>
          <p>
            No provider has received this draft, and no support has been booked.
          </p>
          <p>Service availability has not been confirmed.</p>
          <p>You can return to your saved draft in MapAble Care.</p>
          <div className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href={`/care/requests/${encodeURIComponent(saved.id)}`}>
                View my saved draft
              </Link>
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setSaved(null);
                setSelected(null);
                setDraft({ requestType: "other", title: "", description: "" });
                setReviewed(false);
              }}
            >
              Return to local services
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (selected && activeSearch) {
    return (
      <section
        aria-labelledby="local-draft-heading"
        className="min-w-0 space-y-6 break-words"
      >
        <Button
          variant="outline"
          disabled={saving}
          onClick={() => {
            restoreResultId.current = `local-review-${selected.offeringId}`;
            setSelected(null);
            requestAnimationFrame(() => {
              const result = document.getElementById(
                `local-review-${selected.offeringId}`,
              );
              (result ?? resultHeading.current)?.focus();
            });
          }}
        >
          Back to results
        </Button>
        <h2
          id="local-draft-heading"
          ref={draftHeading}
          tabIndex={-1}
          className="text-2xl font-semibold outline-none"
        >
          Review your private support draft
        </h2>
        <Card>
          <CardContent className="space-y-3 pt-6">
            <h3 className="text-lg font-semibold">{selected.title}</h3>
            <p>{selected.organisationName}</p>
            <p>
              Area: {activeSearch.suburb}
              {activeSearch.state ? `, ${activeSearch.state}` : ""}
            </p>
            {isPersistentOffering(selected) ? (
              <p>
                Reviewed coverage: {selected.matchedCoverage.scopeLabel}.{" "}
                {deliveryLabels[selected.matchedCoverage.deliveryMode]}.
              </p>
            ) : null}
            <p>Availability has not been confirmed.</p>
            <p className="text-sm">{evidenceText(selected)}</p>
          </CardContent>
        </Card>
        <section
          aria-labelledby="local-requirements-heading"
          className="space-y-3 rounded-xl border border-border p-4"
        >
          <h3 id="local-requirements-heading" className="text-lg font-semibold">
            Your search requirements
          </h3>
          <p>
            These requirements will be included in your private draft. To change
            them, return to the search.
          </p>
          <dl className="space-y-2">
            <div>
              <dt className="font-medium">Type of support</dt>
              <dd>{payload?.searchCriteria.serviceType || "No type filter"}</dd>
            </div>
            <div>
              <dt className="font-medium">Required access features</dt>
              <dd>
                {payload?.searchCriteria.accessFeatures.join(", ") ||
                  "None specified"}
              </dd>
            </div>
            <div>
              <dt className="font-medium">Required communication support</dt>
              <dd>
                {payload?.searchCriteria.communicationCapabilities.join(", ") ||
                  "None specified"}
              </dd>
            </div>
          </dl>
        </section>
        <p id="local-draft-privacy">
          Saving keeps this draft in your MapAble Care account. It does not send
          your details to the service or book support. Include only the
          information you want in your private draft.
        </p>
        <form
          onSubmit={saveDraft}
          className="space-y-5"
          aria-describedby="local-draft-privacy"
          aria-busy={saving}
        >
          <fieldset disabled={saving} className="space-y-5">
            <legend className="sr-only">Your support request details</legend>
            <div className="space-y-2">
              <label htmlFor="local-request-type" className="block font-medium">
                Support category
              </label>
              <select
                id="local-request-type"
                className={inputClass}
                value={draft.requestType}
                onChange={(event) =>
                  changeDraft("requestType", event.target.value)
                }
              >
                {requestTypes.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <label
                htmlFor="local-request-title"
                className="block font-medium"
              >
                A short title for your request
              </label>
              <input
                id="local-request-title"
                className={inputClass}
                value={draft.title}
                onChange={(event) => changeDraft("title", event.target.value)}
                required
                minLength={3}
                maxLength={200}
              />
            </div>
            <div className="space-y-2">
              <label
                htmlFor="local-request-description"
                className="block font-medium"
              >
                What support would you like?
              </label>
              <textarea
                id="local-request-description"
                className={inputClass}
                rows={6}
                value={draft.description}
                onChange={(event) =>
                  changeDraft("description", event.target.value)
                }
                required
                maxLength={5000}
              />
            </div>
            <label className="flex min-h-11 items-start gap-3 rounded-lg border border-border p-3">
              <input
                type="checkbox"
                className="mt-1 h-5 w-5 shrink-0"
                checked={reviewed}
                disabled={offeringChanged || Boolean(submissionBlock)}
                onChange={(event) => setReviewed(event.target.checked)}
              />
              <span>
                I have reviewed these details and want to save a private draft.
              </span>
            </label>
          </fieldset>
          {visibleSaveError ? (
            <div
              ref={saveErrorRef}
              tabIndex={-1}
              role="alert"
              className="space-y-3 rounded-lg border border-destructive/50 p-4 outline-none"
            >
              <p>{visibleSaveError}</p>
              {submissionBlock ? (
                <Link
                  href={
                    submissionBlock.existingRequestId
                      ? `/care/requests/${encodeURIComponent(submissionBlock.existingRequestId)}`
                      : "/care/bookings"
                  }
                  className="inline-flex min-h-11 items-center font-semibold text-primary underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Review my existing Care request
                </Link>
              ) : null}
              {signInRequired ? (
                <Link
                  href="/login?callbackUrl=%2Flocal"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center font-semibold text-primary underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Sign in (opens a new tab)
                </Link>
              ) : null}
              {signInRequired ? (
                <p>
                  Return to this tab after signing in, then choose Save private
                  draft again.
                </p>
              ) : null}
            </div>
          ) : null}
          <Button
            type="submit"
            disabled={
              !reviewed ||
              offeringChanged ||
              Boolean(submissionBlock) ||
              !canSaveRequests
            }
            loading={saving}
          >
            {saving ? "Saving private draft…" : "Save private draft"}
          </Button>
        </form>
      </section>
    );
  }

  return (
    <div className="min-w-0 space-y-8 break-words">
      <p id="local-search-help">
        Enter an area yourself; location access is not required. These listings
        describe services and their stated coverage. Availability and
        suitability still need to be confirmed.
      </p>
      <form
        onSubmit={submitSearch}
        className="space-y-5 rounded-xl border border-border p-4 sm:p-6"
        aria-describedby="local-search-help"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="local-suburb" className="block font-medium">
              Town or suburb
            </label>
            <input
              id="local-suburb"
              autoComplete="address-level2"
              className={inputClass}
              value={fields.suburb}
              onChange={(event) =>
                setFields((previous) => ({
                  ...previous,
                  suburb: event.target.value,
                }))
              }
              required
              minLength={2}
              maxLength={100}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="local-state" className="block font-medium">
              State or territory (optional)
            </label>
            <select
              id="local-state"
              className={inputClass}
              value={fields.state}
              onChange={(event) =>
                setFields((previous) => ({
                  ...previous,
                  state: event.target.value,
                }))
              }
            >
              <option value="">Any state or territory</option>
              {LOCAL_STATES.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="space-y-2">
          <label htmlFor="local-service-type" className="block font-medium">
            Type of support (optional)
          </label>
          <input
            id="local-service-type"
            className={inputClass}
            value={fields.serviceType}
            onChange={(event) =>
              setFields((previous) => ({
                ...previous,
                serviceType: event.target.value,
              }))
            }
            maxLength={100}
            aria-describedby="local-service-type-help"
          />
          <p
            id="local-service-type-help"
            className="text-sm text-muted-foreground"
          >
            For example, community access or domestic assistance. Leave blank to
            explore all listed support types.
          </p>
        </div>
        {catalogueMode === "persistent" ? (
          <div className="space-y-2">
            <label htmlFor="local-delivery-mode" className="block font-medium">
              Delivery setting (optional)
            </label>
            <select
              id="local-delivery-mode"
              className={inputClass}
              value={fields.deliveryMode}
              onChange={(event) =>
                setFields((previous) => ({
                  ...previous,
                  deliveryMode: event.target.value,
                }))
              }
            >
              <option value="">Any delivery setting</option>
              {Object.entries(deliveryLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <fieldset className="space-y-4">
          <legend className="mb-2 font-semibold">
            Features you need (optional)
          </legend>
          <p id="local-features-help" className="text-sm text-muted-foreground">
            Separate features with commas. Results must list every feature you
            enter; check the details with the service before relying on them.
          </p>
          {catalogueMode === "persistent" ? (
            <div className="space-y-3">
              <p>
                Choose any features you require, or enter your own terms below.
                Unfamiliar terms remain required and are never removed
                automatically.
              </p>
              {(
                [
                  ["accessFeatures", "step free", "Step free"],
                  ["accessFeatures", "accessible toilet", "Accessible toilet"],
                  ["communicationCapabilities", "aac", "AAC communication"],
                  [
                    "communicationCapabilities",
                    "auslan",
                    "Auslan communication",
                  ],
                ] as const
              ).map(([field, value, label]) => (
                <label
                  key={`${field}:${value}`}
                  className="flex min-h-11 items-center gap-3 rounded border border-border p-3"
                >
                  <input
                    type="checkbox"
                    checked={fields[field]
                      .split(",")
                      .map(normaliseLocalValue)
                      .includes(value)}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setFields((previous) => {
                        const values = previous[field]
                          .split(",")
                          .map((part) => part.trim())
                          .filter(Boolean);
                        return {
                          ...previous,
                          [field]: (checked
                            ? [...values, value]
                            : values.filter(
                                (part) => normaliseLocalValue(part) !== value,
                              )
                          ).join(", "),
                        };
                      });
                    }}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          ) : null}
          <div className="space-y-2">
            <label
              htmlFor="local-access-features"
              className="block font-medium"
            >
              Required access features
            </label>
            <input
              id="local-access-features"
              className={inputClass}
              value={fields.accessFeatures}
              onChange={(event) =>
                setFields((previous) => ({
                  ...previous,
                  accessFeatures: event.target.value,
                }))
              }
              maxLength={500}
              aria-describedby="local-features-help local-access-help"
            />
            <p id="local-access-help" className="text-sm text-muted-foreground">
              For example, step free, accessible toilet.
            </p>
          </div>
          <div className="space-y-2">
            <label htmlFor="local-communication" className="block font-medium">
              Required communication support
            </label>
            <input
              id="local-communication"
              className={inputClass}
              value={fields.communicationCapabilities}
              onChange={(event) =>
                setFields((previous) => ({
                  ...previous,
                  communicationCapabilities: event.target.value,
                }))
              }
              maxLength={500}
              aria-describedby="local-features-help local-communication-help"
            />
            <p
              id="local-communication-help"
              className="text-sm text-muted-foreground"
            >
              For example, AAC or Auslan.
            </p>
          </div>
        </fieldset>
        <Button type="submit" loading={searching}>
          {searching ? "Finding services…" : "Find local services"}
        </Button>
      </form>
      <p role="status" aria-live="polite">
        {searching
          ? "Looking for services in your area…"
          : results
            ? `${results.length} service${results.length === 1 ? "" : "s"} shown.`
            : ""}
      </p>
      {searchError ? (
        <p
          ref={searchErrorRef}
          tabIndex={-1}
          role="alert"
          className="rounded-lg border border-destructive/50 p-4 outline-none"
        >
          {searchError}
        </p>
      ) : null}
      {results && activeSearch ? (
        <section
          aria-labelledby="local-results-heading"
          className="space-y-5"
          aria-busy={searching}
        >
          <h2
            id="local-results-heading"
            ref={resultHeading}
            tabIndex={-1}
            className="text-2xl font-semibold outline-none"
          >
            Services for {activeSearch.suburb}
          </h2>
          {results.length === 0 ? (
            <div className="space-y-3 rounded-xl border border-dashed border-border p-6">
              <p>
                No current published listing meets all your requirements in this
                area.
              </p>
              <p>
                An empty list does not mean that support is unavailable in your
                community. Check the locality, ask MapAble for help, or change
                your search if you choose. Your required features remain
                selected.
              </p>
              <Link
                href="/contact"
                className="inline-flex min-h-11 items-center font-medium text-primary underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                Ask MapAble for help
              </Link>
            </div>
          ) : (
            <ul aria-label="Local support services" className="space-y-4">
              {results.map((offering) => (
                <li key={offering.offeringId}>
                  <Card>
                    <CardContent className="space-y-4 pt-6">
                      <div className="space-y-1">
                        <h3 className="text-xl font-semibold">
                          {offering.title}
                        </h3>
                        <p className="font-medium">
                          {offering.organisationName}
                        </p>
                      </div>
                      <p className="whitespace-pre-wrap">
                        {offering.description}
                      </p>
                      <dl className="space-y-2">
                        {isPersistentOffering(offering) ? (
                          <>
                            <div>
                              <dt className="font-medium">
                                Matched service area
                              </dt>
                              <dd>
                                {offering.matchedCoverage.locality.suburb}
                                {offering.matchedCoverage.locality.state
                                  ? `, ${offering.matchedCoverage.locality.state}`
                                  : ""}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-medium">
                                Coverage and delivery setting
                              </dt>
                              <dd>
                                {offering.matchedCoverage.scopeLabel} —{" "}
                                {
                                  deliveryLabels[
                                    offering.matchedCoverage.deliveryMode
                                  ]
                                }
                              </dd>
                            </div>
                            <div>
                              <dt className="font-medium">
                                Access and communication information for this
                                setting
                              </dt>
                              <dd>
                                {offering.matchedCoverage.features.length ? (
                                  <ul className="list-disc space-y-2 pl-5">
                                    {offering.matchedCoverage.features.map(
                                      (feature) => (
                                        <li
                                          key={`${feature.kind}:${feature.key}`}
                                        >
                                          <span className="font-medium">
                                            {feature.label}
                                          </span>
                                          :{" "}
                                          {feature.value === "SUPPORTED"
                                            ? "Supported"
                                            : feature.value === "NOT_SUPPORTED"
                                              ? "Not supported"
                                              : "Unknown"}
                                          ; {feature.status};{" "}
                                          {feature.basis === "evidence_reviewed"
                                            ? "supporting evidence reviewed"
                                            : "provider declared"}
                                          .
                                          {feature.expiresAt ? (
                                            <>
                                              {" "}
                                              Review due{" "}
                                              <time
                                                dateTime={feature.expiresAt}
                                              >
                                                {new Date(
                                                  feature.expiresAt,
                                                ).toLocaleDateString("en-AU")}
                                              </time>
                                              .
                                            </>
                                          ) : null}
                                        </li>
                                      ),
                                    )}
                                  </ul>
                                ) : (
                                  "No scoped features recorded"
                                )}
                              </dd>
                            </div>
                            {offering.hasOtherMatchingCoverage ? (
                              <div>
                                <dt className="font-medium">Other settings</dt>
                                <dd>
                                  This service has other matching settings. This
                                  result and any private draft use only the
                                  setting shown above.
                                </dd>
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <>
                            <div>
                              <dt className="font-medium">
                                Listed service areas
                              </dt>
                              <dd>{offering.serviceAreas.join(", ")}</dd>
                            </div>
                            <div>
                              <dt className="font-medium">
                                How support is offered
                              </dt>
                              <dd>
                                {offering.deliveryModes.length
                                  ? offering.deliveryModes.join(", ")
                                  : "Not specified"}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-medium">
                                Access features listed by the service
                              </dt>
                              <dd>
                                {offering.accessFeatures.length
                                  ? offering.accessFeatures.join(", ")
                                  : "Not specified"}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-medium">
                                Communication support listed by the service
                              </dt>
                              <dd>
                                {offering.communicationCapabilities.length
                                  ? offering.communicationCapabilities.join(
                                      ", ",
                                    )
                                  : "Not specified"}
                              </dd>
                            </div>
                          </>
                        )}
                        <div>
                          <dt className="font-medium">Availability</dt>
                          <dd>Not confirmed</dd>
                        </div>
                      </dl>
                      <p className="text-sm">{evidenceText(offering)}</p>
                      <p className="text-sm text-muted-foreground">
                        {isPersistentOffering(offering)
                          ? "Publication and evidence checked "
                          : "Service details last updated "}
                        <time
                          dateTime={
                            isPersistentOffering(offering)
                              ? offering.checkedAt
                              : offering.freshness.updatedAt
                          }
                        >
                          {new Date(
                            isPersistentOffering(offering)
                              ? offering.checkedAt
                              : offering.freshness.updatedAt,
                          ).toLocaleDateString("en-AU")}
                        </time>
                        .
                      </p>
                      {canSaveRequests ? (
                        <Button
                          id={`local-review-${offering.offeringId}`}
                          onClick={() => chooseOffering(offering)}
                          aria-label={`Review a private draft for ${offering.title} from ${offering.organisationName}`}
                        >
                          Review a private draft
                        </Button>
                      ) : (
                        <p className="text-sm">
                          Private support drafts are not available here yet.
                        </p>
                      )}
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}
          <nav
            aria-label="Service result pages"
            className="flex flex-wrap items-center gap-3"
          >
            {pageIndex > 0 ? (
              <Button
                variant="outline"
                disabled={searching}
                onClick={() =>
                  void runSearch(
                    activeSearch,
                    pageCursors[pageIndex - 1],
                    pageIndex - 1,
                  )
                }
              >
                Previous services
              </Button>
            ) : null}
            <span>Page {pageIndex + 1}</span>
            {nextCursor ? (
              <Button
                variant="outline"
                disabled={searching}
                onClick={() =>
                  void runSearch(activeSearch, nextCursor, pageIndex + 1)
                }
              >
                Next services
              </Button>
            ) : null}
          </nav>
        </section>
      ) : null}
    </div>
  );
}
