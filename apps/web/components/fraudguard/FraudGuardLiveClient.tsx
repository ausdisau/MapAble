"use client";

import { useEffect, useState } from "react";

import { FraudGuardWorkspace } from "./FraudGuardWorkspace";
import type {
  FraudGuardCaseView,
  FraudGuardParticipantInput,
  FraudGuardReviewInput,
} from "./types";

type CaseListResponse = {
  cases: FraudGuardCaseView[];
  mode: "advisory";
  actor: { canReview: boolean };
  nextCursor?: string;
};

const actionClass =
  "min-h-12 rounded-xl border border-[#005B7F] bg-white px-4 py-3 font-bold text-[#005B7F] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#005B7F] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error(
        "Your session has ended. Sign in again to view your payment checks.",
      );
    }
    if (response.status === 409) {
      throw new Error(
        "This check has changed. Refresh the workspace and read the latest information before trying again.",
      );
    }
    if (response.status === 404 || response.status === 403) {
      throw new Error(
        "This record is not available in your authorised workspace.",
      );
    }
    if (response.status === 503) {
      throw new Error(
        "Payment checks are currently unavailable. No result is being shown as a completed check.",
      );
    }
    throw new Error(
      "We could not confirm the result. Refresh the workspace before trying again.",
    );
  }
  if (body === null || typeof body !== "object") {
    throw new Error(
      "The server did not return a usable result. Refresh the workspace before trying again.",
    );
  }
  return body as T;
}

export function FraudGuardLiveClient() {
  const [cases, setCases] = useState<FraudGuardCaseView[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [invoiceId, setInvoiceId] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void requestJson<CaseListResponse>("/api/fraudguard/cases", {
      signal: controller.signal,
    })
      .then((result) => {
        if (!Array.isArray(result.cases) || result.mode !== "advisory") {
          throw new Error(
            "Payment checks are unavailable in this environment.",
          );
        }
        setCases(result.cases);
        setNextCursor(result.nextCursor);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to load payment checks.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function loadCases(append = false) {
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const suffix =
        append && nextCursor ? `?cursor=${encodeURIComponent(nextCursor)}` : "";
      const result = await requestJson<CaseListResponse>(
        `/api/fraudguard/cases${suffix}`,
      );
      if (!Array.isArray(result.cases) || result.mode !== "advisory") {
        throw new Error("Payment checks are unavailable in this environment.");
      }
      setCases((previous) =>
        append
          ? [
              ...new Map(
                [...previous, ...result.cases].map((item) => [item.id, item]),
              ).values(),
            ]
          : result.cases,
      );
      setNextCursor(result.nextCursor);
      setMessage(append ? "More checks loaded." : "Payment checks refreshed.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to load payment checks.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function assessInvoice() {
    if (!invoiceId.trim() || checking) return;
    setChecking(true);
    setError("");
    setMessage("");
    try {
      const result = await requestJson<{ case: FraudGuardCaseView }>(
        `/api/fraudguard/invoices/${encodeURIComponent(invoiceId.trim())}/assess`,
        { method: "POST", body: "{}" },
      );
      if (!result.case?.id)
        throw new Error(
          "The invoice check did not return a reviewable record.",
        );
      setCases((previous) => [
        result.case,
        ...previous.filter((item) => item.id !== result.case.id),
      ]);
      setMessage(
        "Invoice check completed. Select its entry below to read the findings.",
      );
      setInvoiceId("");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "We could not confirm the invoice check. Refresh before trying again.",
      );
    } finally {
      setChecking(false);
    }
  }

  async function updateCase(
    caseId: string,
    action: "respond" | "review",
    input: FraudGuardParticipantInput | FraudGuardReviewInput,
  ): Promise<FraudGuardCaseView> {
    const result = await requestJson<{ case: FraudGuardCaseView }>(
      `/api/fraudguard/cases/${encodeURIComponent(caseId)}/${action}`,
      { method: "POST", body: JSON.stringify(input) },
    );
    if (!result.case?.id)
      throw new Error(
        "We could not confirm the updated record. Refresh before trying again.",
      );
    setCases((previous) =>
      previous.map((item) => (item.id === result.case.id ? result.case : item)),
    );
    return result.case;
  }

  return (
    <>
      <FraudGuardWorkspace
        cases={cases}
        mode="advisory"
        loading={loading}
        onRespond={(id, input) => updateCase(id, "respond", input)}
        onReview={(id, input) => updateCase(id, "review", input)}
      >
        <section
          aria-labelledby="fraudguard-check-heading"
          className="space-y-4 rounded-2xl border border-slate-300 bg-white p-5"
        >
          <h2 id="fraudguard-check-heading" className="text-xl font-bold">
            Check an invoice
          </h2>
          <p className="text-slate-700">
            Enter an invoice ID from your Billing Centre. You can only check
            invoices you are authorised to access. Findings are advisory and do
            not change a payment.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void assessInvoice();
            }}
            className="space-y-3"
          >
            <label
              htmlFor="fraudguard-invoice-id"
              className="block font-semibold"
            >
              Invoice ID
            </label>
            <input
              id="fraudguard-invoice-id"
              value={invoiceId}
              onChange={(event) => setInvoiceId(event.target.value)}
              maxLength={200}
              autoComplete="off"
              disabled={checking}
              className="min-h-12 w-full rounded-xl border border-slate-400 p-3 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#005B7F]"
            />
            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={checking || !invoiceId.trim()}
                className={actionClass}
              >
                {checking ? "Checking invoice…" : "Check invoice"}
              </button>
              <button
                type="button"
                disabled={loading || checking}
                onClick={() => void loadCases()}
                className={actionClass}
              >
                Refresh workspace
              </button>
            </div>
          </form>
          <p role="status" aria-live="polite">
            {loading ? "Loading authorised payment checks…" : message}
          </p>
          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-red-800 bg-red-50 p-3 text-red-950"
            >
              {error}
            </p>
          ) : null}
        </section>
      </FraudGuardWorkspace>
      {nextCursor && !loading ? (
        <button
          type="button"
          onClick={() => void loadCases(true)}
          className={`${actionClass} mx-4 mt-6 sm:mx-6`}
        >
          Load more payment checks
        </button>
      ) : null}
    </>
  );
}
