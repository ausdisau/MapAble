"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import type {
  FraudGuardCaseView,
  FraudGuardParticipantInput,
  FraudGuardParticipantResponse,
  FraudGuardReviewDecision,
  FraudGuardReviewInput,
} from "./types";

const focusClass =
  "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#005B7F] focus-visible:ring-offset-2";
const buttonClass = `inline-flex min-h-12 items-center justify-center rounded-xl border border-[#005B7F] px-4 py-3 font-bold ${focusClass} disabled:cursor-not-allowed disabled:opacity-60`;
const fieldClass = `w-full rounded-xl border border-slate-400 bg-white p-3 text-slate-950 ${focusClass}`;

const statusLabels: Record<FraudGuardCaseView["status"], string> = {
  open: "Needs a check",
  awaiting_information: "Waiting for information",
  reviewed: "Review recorded",
  escalated: "Further review recorded",
};

export const participantResponseLabels: Record<
  FraudGuardParticipantResponse,
  string
> = {
  matches: "This matches what happened",
  partly_matches: "Only part of this happened",
  not_received: "I did not receive this support",
  need_time: "I need more time",
  unsure: "I am not sure",
  independent_help: "I want independent help",
};

export const reviewDecisionLabels: Record<FraudGuardReviewDecision, string> = {
  valid: "No discrepancy found",
  corrected: "Record a correction",
  needs_information: "Request more information",
  escalate: "Request independent review",
};

function formatAmount(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-AU", {
      style: "currency",
      currency,
      currencyDisplay: "code",
    }).format(cents / 100);
  } catch {
    return `${currency} ${(cents / 100).toFixed(2)}`;
  }
}

export function FraudGuardWorkspace({
  cases,
  mode,
  onRespond,
  onReview,
  children,
  loading = false,
}: {
  cases: FraudGuardCaseView[];
  mode: "synthetic" | "advisory";
  children?: ReactNode;
  loading?: boolean;
  onRespond?: (
    caseId: string,
    input: FraudGuardParticipantInput,
  ) => Promise<FraudGuardCaseView>;
  onReview?: (
    caseId: string,
    input: FraudGuardReviewInput,
  ) => Promise<FraudGuardCaseView>;
}) {
  const prefix = useId();
  const [records, setRecords] = useState(cases);
  const [selectedId, setSelectedId] = useState(cases[0]?.id ?? "");
  const [query, setQuery] = useState("");
  const [largerText, setLargerText] = useState(false);
  const [response, setResponse] = useState<FraudGuardParticipantResponse | "">(
    "",
  );
  const [note, setNote] = useState("");
  const [decision, setDecision] = useState<FraudGuardReviewDecision | "">("");
  const [reason, setReason] = useState("");
  const [independentReview, setIndependentReview] = useState(false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusAfterSelection = useRef(false);

  useEffect(() => setRecords(cases), [cases]);
  useEffect(() => {
    if (focusAfterSelection.current) {
      headingRef.current?.focus();
      focusAfterSelection.current = false;
    }
  }, [selectedId]);

  const selected = records.find((item) => item.id === selectedId) ?? records[0];
  const selectedRevision = selected
    ? `${selected.id}:${selected.version}:${selected.snapshot.assessedAt}:${selected.snapshot.isStale}`
    : "";
  useEffect(() => {
    // A refreshed case requires a fresh response or attestation for that version.
    setResponse("");
    setNote("");
    setDecision("");
    setReason("");
    setIndependentReview(false);
  }, [selectedRevision]);
  const visibleCases = records.filter((item) =>
    `${item.title} ${item.invoiceLabel}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );

  function selectCase(id: string) {
    focusAfterSelection.current = true;
    if (id === selectedId) headingRef.current?.focus();
    setSelectedId(id);
    setResponse("");
    setNote("");
    setDecision("");
    setReason("");
    setIndependentReview(false);
    setFeedback("");
    setError("");
  }

  async function save(
    action: () => Promise<FraudGuardCaseView>,
    message: string,
  ) {
    setPending(true);
    setFeedback("");
    setError("");
    try {
      const updated = await action();
      setRecords((previous) =>
        previous.map((item) => (item.id === updated.id ? updated : item)),
      );
      setFeedback(message);
      setResponse("");
      setNote("");
      setDecision("");
      setReason("");
      setIndependentReview(false);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "We could not confirm the result. Refresh this case before trying again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      className={`mx-auto max-w-7xl space-y-6 p-4 text-slate-900 sm:p-6 ${largerText ? "text-lg" : "text-base"}`}
    >
      <header className="space-y-3">
        <p className="font-bold text-[#005B7F]">MapAble · FraudGuard</p>
        <h1 className="text-3xl font-black tracking-tight sm:text-4xl">
          Payments and support protection
        </h1>
        <p className="max-w-3xl leading-relaxed text-slate-700">
          Understand a payment check, explain what happened and keep support
          needs visible while a person reviews the information.
        </p>
        <button
          type="button"
          aria-pressed={largerText}
          onClick={() => setLargerText((value) => !value)}
          className={`${buttonClass} bg-white text-[#005B7F]`}
        >
          {largerText ? "Use standard text" : "Use larger text"}
        </button>
      </header>

      <section
        aria-label={
          mode === "synthetic" ? "Synthetic demonstration" : "Advisory mode"
        }
        className="rounded-2xl border-2 border-[#005B7F] bg-[#F0F9FC] p-5"
      >
        <h2 className="text-xl font-bold">
          {mode === "synthetic"
            ? "Synthetic demonstration — fictional records"
            : "Advisory checks with human review"}
        </h2>
        <p className="mt-2 leading-relaxed">
          {mode === "synthetic"
            ? "Try the review and communication steps using made-up examples. Changes last only while this demonstration is open."
            : "A check highlights information that needs attention. It does not establish that someone has committed fraud."}
        </p>
        <p className="mt-2 leading-relaxed">
          These actions do not move money, change a plan, stop support or send a
          report to an outside agency.
        </p>
      </section>

      {children}

      <div aria-live="polite" aria-atomic="true" className="min-h-6">
        {feedback ? (
          <p className="rounded-xl border border-emerald-700 bg-emerald-50 p-3 text-emerald-950">
            {feedback}
          </p>
        ) : null}
      </div>
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-red-800 bg-red-50 p-4 text-red-950"
        >
          {error}
        </p>
      ) : null}

      <div
        hidden={loading}
        className={
          loading
            ? "hidden"
            : "grid items-start gap-6 lg:grid-cols-[minmax(16rem,1fr)_minmax(0,2fr)]"
        }
      >
        <section
          aria-labelledby={`${prefix}-cases-heading`}
          className="space-y-4"
        >
          <h2 id={`${prefix}-cases-heading`} className="text-2xl font-bold">
            Payment checks ({records.length})
          </h2>
          <div>
            <label
              htmlFor={`${prefix}-search`}
              className="mb-2 block font-semibold"
            >
              Find a check by title or invoice
            </label>
            <input
              id={`${prefix}-search`}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={fieldClass}
            />
          </div>
          {records.length === 0 ? (
            <p className="rounded-xl border border-slate-300 bg-white p-5">
              No payment checks are available in your authorised workspace.
            </p>
          ) : visibleCases.length === 0 ? (
            <p role="status">No checks match this search.</p>
          ) : (
            <ul className="space-y-3">
              {visibleCases.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={selected?.id === item.id}
                    disabled={pending}
                    onClick={() => selectCase(item.id)}
                    className={`w-full rounded-2xl border-2 p-4 text-left ${focusClass} ${selected?.id === item.id ? "border-[#005B7F] bg-[#F0F9FC]" : "border-slate-300 bg-white hover:border-[#005B7F]"}`}
                  >
                    <span className="block text-sm font-semibold text-slate-600">
                      {item.invoiceLabel} ·{" "}
                      {formatAmount(item.amountCents, item.currency)}
                    </span>
                    <span className="mt-1 block font-bold">{item.title}</span>
                    <span className="mt-2 block text-sm text-slate-700">
                      {statusLabels[item.status]}
                    </span>
                    {item.continuity.level !== "routine" ? (
                      <span className="mt-2 block text-sm font-bold text-amber-950">
                        {item.continuity.level === "urgent"
                          ? "Urgent support continuity concern"
                          : "Support continuity needs attention"}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {selected ? (
          <section
            aria-labelledby={`${prefix}-detail-heading`}
            aria-busy={pending}
            className="min-w-0 space-y-6 rounded-2xl border border-slate-300 bg-white p-5 sm:p-6"
          >
            <header className="space-y-2">
              <p className="font-semibold text-slate-600">
                {selected.invoiceLabel}
              </p>
              <h2
                ref={headingRef}
                id={`${prefix}-detail-heading`}
                tabIndex={-1}
                className={`rounded text-2xl font-bold ${focusClass}`}
              >
                {selected.title}
              </h2>
              <p className="font-semibold text-[#005B7F]">
                {statusLabels[selected.status]} ·{" "}
                {formatAmount(selected.amountCents, selected.currency)}
              </p>
              <p className="leading-relaxed">{selected.participantMessage}</p>
              <p className="text-sm text-slate-600">
                Invoice information checked at {selected.snapshot.assessedAt}.
              </p>
            </header>

            {selected.snapshot.isStale ? (
              <p
                role="alert"
                className="rounded-xl border border-amber-800 bg-amber-50 p-4 text-amber-950"
              >
                The invoice has changed since this check. Check the invoice
                again before recording a review. Your response can still
                describe the information shown here.
              </p>
            ) : null}

            <section
              aria-labelledby={`${prefix}-continuity-heading`}
              className={`rounded-xl border p-4 ${selected.continuity.level === "routine" ? "border-slate-300 bg-slate-50" : "border-amber-700 bg-amber-50"}`}
            >
              <h3
                id={`${prefix}-continuity-heading`}
                className="text-lg font-bold"
              >
                {selected.continuity.level === "urgent"
                  ? "Support continuity — urgent attention"
                  : "Keeping support needs visible"}
              </h3>
              <p className="mt-2 leading-relaxed">
                {selected.continuity.message}
              </p>
            </section>

            <section aria-labelledby={`${prefix}-findings-heading`}>
              <h3
                id={`${prefix}-findings-heading`}
                className="text-xl font-bold"
              >
                Why this needs a check
              </h3>
              {selected.findings.length === 0 ? (
                <p className="mt-3 leading-relaxed">
                  No discrepancies were detected by these checks. This does not
                  verify that the service was delivered.
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {selected.findings.map((finding) => (
                    <li key={finding.id}>
                      <details className="rounded-xl border border-slate-300 bg-slate-50">
                        <summary
                          className={`min-h-12 cursor-pointer rounded-xl p-4 font-bold ${focusClass}`}
                        >
                          {finding.title}
                        </summary>
                        <div className="space-y-3 px-4 pb-4 leading-relaxed">
                          <p>{finding.explanation}</p>
                          <dl className="space-y-3">
                            {[
                              ["What the records show", finding.observed],
                              ["What needs to match", finding.expected],
                              ["What is still uncertain", finding.uncertainty],
                              ["Next step", finding.nextStep],
                              ["Rule reference", finding.ruleCode],
                            ].map(([label, detail]) => (
                              <div key={label}>
                                <dt className="font-bold">{label}</dt>
                                <dd className="mt-1 break-words text-slate-700">
                                  {detail}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {selected.capabilities.canRespond && onRespond ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!response || pending) return;
                  void save(
                    () =>
                      onRespond(selected.id, {
                        response,
                        note: note.trim(),
                        expectedVersion: selected.version,
                      }),
                    mode === "synthetic"
                      ? "Demonstration response recorded for this page only."
                      : "Your response was recorded. It does not approve a payment or change your support.",
                  );
                }}
                className="space-y-4 border-t border-slate-300 pt-6"
              >
                <fieldset disabled={pending} className="space-y-3">
                  <legend className="text-xl font-bold">
                    Tell us what happened
                  </legend>
                  <p
                    id={`${prefix}-response-help`}
                    className="leading-relaxed text-slate-700"
                  >
                    Take the time you need. A late or missing response is not
                    consent and does not mean you did anything wrong.
                  </p>
                  {(
                    Object.entries(participantResponseLabels) as Array<
                      [FraudGuardParticipantResponse, string]
                    >
                  ).map(([value, label]) => (
                    <label
                      key={value}
                      className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-slate-300 p-3"
                    >
                      <input
                        type="radio"
                        name={`${prefix}-response`}
                        value={value}
                        checked={response === value}
                        onChange={() => setResponse(value)}
                        aria-describedby={`${prefix}-response-help`}
                        className={`mt-1 h-5 w-5 shrink-0 ${focusClass}`}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                  <label
                    htmlFor={`${prefix}-note`}
                    className="block font-semibold"
                  >
                    Anything else you want to say (optional)
                  </label>
                  <textarea
                    id={`${prefix}-note`}
                    aria-describedby={`${prefix}-note-visibility`}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={2000}
                    rows={3}
                    className={fieldClass}
                  />
                  <p
                    id={`${prefix}-note-visibility`}
                    className="text-sm leading-relaxed text-slate-700"
                  >
                    Your response and note will appear in this review history.
                    Authorised billing staff for this provider can read them.
                    This form does not send a private message to an advocate.
                  </p>
                </fieldset>
                <button
                  type="submit"
                  disabled={!response || pending}
                  className={`${buttonClass} bg-[#005B7F] text-white`}
                >
                  {pending ? "Recording response…" : "Record my response"}
                </button>
              </form>
            ) : null}

            {selected.capabilities.canReview && onReview ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (
                    !decision ||
                    reason.trim().length < 12 ||
                    !independentReview ||
                    selected.snapshot.isStale ||
                    pending
                  )
                    return;
                  void save(
                    () =>
                      onReview(selected.id, {
                        decision,
                        reason: reason.trim(),
                        expectedVersion: selected.version,
                        conflictOfInterest: false,
                      }),
                    mode === "synthetic"
                      ? "Demonstration review recorded for this page only."
                      : "Review recorded. No payment or support decision was executed.",
                  );
                }}
                className="space-y-4 border-t border-slate-300 pt-6"
              >
                <h3 className="text-xl font-bold">Record a human review</h3>
                <p className="leading-relaxed text-slate-700">
                  Use the evidence and consider alternative explanations. A
                  record of review is not an approval to move money. Cases
                  involving your own work or interests need an independent
                  reviewer.
                </p>
                <label
                  htmlFor={`${prefix}-decision`}
                  className="block font-semibold"
                >
                  Review outcome
                </label>
                <select
                  id={`${prefix}-decision`}
                  value={decision}
                  onChange={(event) =>
                    setDecision(
                      event.target.value as FraudGuardReviewDecision | "",
                    )
                  }
                  disabled={pending}
                  className={fieldClass}
                >
                  <option value="">Choose an outcome</option>
                  {(
                    Object.entries(reviewDecisionLabels) as Array<
                      [FraudGuardReviewDecision, string]
                    >
                  ).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <label
                  htmlFor={`${prefix}-reason`}
                  className="block font-semibold"
                >
                  Reasons and evidence considered
                </label>
                <textarea
                  id={`${prefix}-reason`}
                  aria-describedby={`${prefix}-reason-help`}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  minLength={12}
                  maxLength={2000}
                  rows={4}
                  disabled={pending}
                  className={fieldClass}
                />
                <p
                  id={`${prefix}-reason-help`}
                  className="text-sm text-slate-700"
                >
                  Provide at least 12 characters. Explain the evidence and any
                  unresolved questions in plain language. The participant and
                  authorised billing staff can read your reason in the review
                  history.
                </p>
                <label className="flex min-h-12 items-start gap-3 rounded-xl border border-slate-300 p-3">
                  <input
                    type="checkbox"
                    checked={independentReview}
                    onChange={(event) =>
                      setIndependentReview(event.target.checked)
                    }
                    disabled={pending || selected.snapshot.isStale}
                    className={`mt-1 h-5 w-5 shrink-0 ${focusClass}`}
                  />
                  <span>
                    I have no personal, employment or financial interest in this
                    review and did not prepare or approve this invoice.
                  </span>
                </label>
                <button
                  type="submit"
                  disabled={
                    !decision ||
                    reason.trim().length < 12 ||
                    !independentReview ||
                    selected.snapshot.isStale ||
                    pending
                  }
                  className={`${buttonClass} bg-[#005B7F] text-white`}
                >
                  {pending ? "Recording review…" : "Record review"}
                </button>
              </form>
            ) : null}

            <section
              aria-labelledby={`${prefix}-history-heading`}
              className="border-t border-slate-300 pt-6"
            >
              <h3
                id={`${prefix}-history-heading`}
                className="text-xl font-bold"
              >
                Review history
              </h3>
              {selected.events.length === 0 ? (
                <p className="mt-3">No review has been recorded.</p>
              ) : (
                <ol className="mt-3 space-y-4">
                  {selected.events.map((event) => (
                    <li
                      key={event.id}
                      className="border-l-4 border-[#005B7F] pl-4"
                    >
                      <p className="font-bold">{event.label}</p>
                      <p className="mt-1 leading-relaxed">{event.detail}</p>
                      <time
                        dateTime={event.at}
                        className="mt-1 block text-sm text-slate-600"
                      >
                        {event.at}
                      </time>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </section>
        ) : null}
      </div>
    </div>
  );
}
