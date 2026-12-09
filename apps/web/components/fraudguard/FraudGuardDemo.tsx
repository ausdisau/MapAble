"use client";

import { useMemo, useState } from "react";

import { createFraudGuardDemoCases } from "./demo-cases";
import {
  FraudGuardWorkspace,
  participantResponseLabels,
  reviewDecisionLabels,
} from "./FraudGuardWorkspace";
import type {
  FraudGuardCaseView,
  FraudGuardParticipantInput,
  FraudGuardReviewInput,
} from "./types";

export function FraudGuardDemo() {
  const [records, setRecords] = useState(createFraudGuardDemoCases);
  const [audience, setAudience] = useState<"participant" | "reviewer">(
    "participant",
  );
  const cases = useMemo(
    () =>
      records.map((item) => ({
        ...item,
        capabilities: {
          canRespond: audience === "participant",
          canReview: audience === "reviewer",
        },
      })),
    [records, audience],
  );

  function recordDemoAction(
    id: string,
    input: FraudGuardParticipantInput | FraudGuardReviewInput,
  ): Promise<FraudGuardCaseView> {
    const existing = cases.find((item) => item.id === id);
    if (!existing || existing.version !== input.expectedVersion) {
      return Promise.reject(
        new Error(
          "This fictional record has changed. Select it again before trying this step.",
        ),
      );
    }
    const isResponse = "response" in input;
    const status: FraudGuardCaseView["status"] = isResponse
      ? input.response === "need_time" || input.response === "unsure"
        ? "awaiting_information"
        : input.response === "independent_help"
          ? "escalated"
          : existing.status
      : input.decision === "needs_information"
        ? "awaiting_information"
        : input.decision === "escalate"
          ? "escalated"
          : "reviewed";
    const updated: FraudGuardCaseView = {
      ...existing,
      status,
      version: existing.version + 1,
      events: [
        ...existing.events,
        {
          id: `${id}-demo-${existing.version + 1}`,
          at: new Date().toISOString(),
          label: isResponse
            ? participantResponseLabels[input.response]
            : reviewDecisionLabels[input.decision],
          detail: isResponse
            ? input.note ||
              "Demonstration response. No outside service has been contacted."
            : input.reason,
        },
      ],
    };
    setRecords((previous) =>
      previous.map((item) => (item.id === id ? updated : item)),
    );
    return Promise.resolve(updated);
  }

  return (
    <>
      <fieldset className="mx-auto mt-6 max-w-7xl space-y-3 px-4 sm:px-6">
        <legend className="text-lg font-bold">
          Choose a demonstration perspective
        </legend>
        <p className="text-slate-700">
          This changes fictional examples only. Access to real records is
          controlled by your signed-in account.
        </p>
        <div className="flex flex-wrap gap-4">
          {(["participant", "reviewer"] as const).map((value) => (
            <label
              key={value}
              className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-400 bg-white px-4 py-3"
            >
              <input
                type="radio"
                name="fraudguard-demo-perspective"
                value={value}
                checked={audience === value}
                onChange={() => setAudience(value)}
                className="h-5 w-5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#005B7F]"
              />
              <span>
                {value === "participant"
                  ? "Participant perspective"
                  : "Reviewer perspective"}
              </span>
            </label>
          ))}
          <button
            type="button"
            onClick={() => setRecords(createFraudGuardDemoCases())}
            className="min-h-12 rounded-xl border border-[#005B7F] bg-white px-4 py-3 font-bold text-[#005B7F] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#005B7F] focus-visible:ring-offset-2"
          >
            Reset fictional examples
          </button>
        </div>
      </fieldset>
      <FraudGuardWorkspace
        key={audience}
        cases={cases}
        mode="synthetic"
        onRespond={recordDemoAction}
        onReview={recordDemoAction}
      />
    </>
  );
}
