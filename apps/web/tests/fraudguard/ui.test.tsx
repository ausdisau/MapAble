/** @vitest-environment jsdom */
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createFraudGuardDemoCases } from "@/components/fraudguard/demo-cases";
import { FraudGuardDemo } from "@/components/fraudguard/FraudGuardDemo";
import { FraudGuardLiveClient } from "@/components/fraudguard/FraudGuardLiveClient";
import { FraudGuardWorkspace } from "@/components/fraudguard/FraudGuardWorkspace";
import type { FraudGuardCaseView } from "@/components/fraudguard/types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function example(
  overrides: Partial<FraudGuardCaseView> = {},
): FraudGuardCaseView {
  return { ...createFraudGuardDemoCases()[0], ...overrides };
}

describe("FraudGuard participant and reviewer safeguards", () => {
  it("does not preselect consent or show reviewer controls to a participant", () => {
    render(
      <FraudGuardWorkspace
        cases={[example()]}
        mode="advisory"
        onRespond={vi.fn()}
        onReview={vi.fn()}
      />,
    );
    expect(
      (
        screen.getByRole("button", {
          name: "Record my response",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      screen
        .getAllByRole("radio")
        .every((radio) => !(radio as HTMLInputElement).checked),
    ).toBe(true);
    expect(screen.queryByRole("button", { name: "Record review" })).toBeNull();
    expect(
      screen.getByText(/late or missing response is not consent/i),
    ).toBeTruthy();
    expect(
      screen
        .getByLabelText(/Anything else you want to say/)
        .getAttribute("aria-describedby"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Authorised billing staff for this provider can read them/,
      ),
    ).toBeTruthy();
  });

  it("uses the invoice currency instead of implying every payment is in Australian dollars", () => {
    render(
      <FraudGuardWorkspace
        cases={[example({ currency: "USD" })]}
        mode="advisory"
      />,
    );
    expect(screen.getAllByText(/USD.*124\.00/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/AUD.*124\.00/)).toBeNull();
  });

  it("requires a fresh outcome and attestation when a refreshed case has a new version", async () => {
    const user = userEvent.setup();
    const initial = example({
      capabilities: { canReview: true, canRespond: false },
    });
    const onReview = vi.fn();
    const { rerender } = render(
      <FraudGuardWorkspace
        cases={[initial]}
        mode="advisory"
        onReview={onReview}
      />,
    );
    await user.selectOptions(screen.getByLabelText("Review outcome"), "valid");
    await user.type(
      screen.getByLabelText("Reasons and evidence considered"),
      "The original evidence was reconciled.",
    );
    await user.click(screen.getByRole("checkbox"));
    expect(
      (
        screen.getByRole("button", {
          name: "Record review",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    rerender(
      <FraudGuardWorkspace
        cases={[{ ...initial, version: 2 }]}
        mode="advisory"
        onReview={onReview}
      />,
    );
    await waitFor(() =>
      expect(
        (screen.getByLabelText("Review outcome") as HTMLSelectElement).value,
      ).toBe(""),
    );
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(
      false,
    );
    expect(
      (
        screen.getByRole("button", {
          name: "Record review",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(onReview).not.toHaveBeenCalled();
  });

  it("records an AAC-friendly request for more time without approving payment", async () => {
    const user = userEvent.setup();
    const onRespond = vi
      .fn()
      .mockResolvedValue(
        example({ status: "awaiting_information", version: 2 }),
      );
    render(
      <FraudGuardWorkspace
        cases={[example()]}
        mode="advisory"
        onRespond={onRespond}
      />,
    );
    await user.click(screen.getByRole("radio", { name: "I need more time" }));
    await user.click(
      screen.getByRole("button", { name: "Record my response" }),
    );
    expect(onRespond).toHaveBeenCalledExactlyOnceWith("demo-duplicate", {
      response: "need_time",
      note: "",
      expectedVersion: 1,
    });
    expect(
      screen.getByText(
        /Your response was recorded. It does not approve a payment/i,
      ),
    ).toBeTruthy();
    expect(
      screen.getAllByText(/Waiting for information/).length,
    ).toBeGreaterThan(0);
  });

  it("requires a deliberate review outcome, meaningful reason and conflict attestation", async () => {
    const user = userEvent.setup();
    const onReview = vi.fn().mockResolvedValue(
      example({
        status: "reviewed",
        version: 2,
        capabilities: { canReview: true, canRespond: false },
      }),
    );
    render(
      <FraudGuardWorkspace
        cases={[
          example({ capabilities: { canReview: true, canRespond: false } }),
        ]}
        mode="advisory"
        onReview={onReview}
      />,
    );
    const save = screen.getByRole("button", {
      name: "Record review",
    }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await user.selectOptions(screen.getByLabelText("Review outcome"), "valid");
    await user.type(
      screen.getByLabelText("Reasons and evidence considered"),
      "The second invoice replaced the first and its credit note was checked.",
    );
    expect(save.disabled).toBe(true);
    await user.click(
      screen.getByRole("checkbox", {
        name: /I have no personal, employment or financial interest/,
      }),
    );
    expect(save.disabled).toBe(false);
    await user.click(save);
    expect(onReview).toHaveBeenCalledExactlyOnceWith("demo-duplicate", {
      decision: "valid",
      reason:
        "The second invoice replaced the first and its credit note was checked.",
      expectedVersion: 1,
      conflictOfInterest: false,
    });
  });

  it("keeps a stale invoice review disabled while allowing a participant explanation", async () => {
    const user = userEvent.setup();
    const onReview = vi.fn();
    render(
      <FraudGuardWorkspace
        cases={[
          example({
            snapshot: { assessedAt: "2026-12-01T01:00:00Z", isStale: true },
            capabilities: { canReview: true, canRespond: true },
          }),
        ]}
        mode="advisory"
        onReview={onReview}
        onRespond={vi.fn()}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "invoice has changed",
    );
    await user.selectOptions(screen.getByLabelText("Review outcome"), "valid");
    await user.type(
      screen.getByLabelText("Reasons and evidence considered"),
      "This is a sufficiently detailed review reason.",
    );
    expect(
      (
        screen.getByRole("button", {
          name: "Record review",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      screen.getByRole("radio", { name: "I need more time" }),
    ).toBeTruthy();
    expect(onReview).not.toHaveBeenCalled();
  });

  it("hides both action forms when the server grants neither capability", () => {
    render(
      <FraudGuardWorkspace
        cases={[
          example({ capabilities: { canReview: false, canRespond: false } }),
        ]}
        mode="advisory"
        onReview={vi.fn()}
        onRespond={vi.fn()}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Record my response" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Record review" })).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Review history" }),
    ).toBeTruthy();
  });

  it("moves focus to a selected case and describes continuity without a risk score", async () => {
    const user = userEvent.setup();
    render(
      <FraudGuardWorkspace
        cases={createFraudGuardDemoCases()}
        mode="synthetic"
      />,
    );
    await user.click(screen.getByRole("button", { name: /DEMO-3001/ }));
    const heading = screen.getByRole("heading", {
      name: "An account error may interrupt support",
    });
    expect(document.activeElement).toBe(heading);
    expect(
      screen.getByRole("heading", {
        name: "Support continuity — urgent attention",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /possible administration error, not evidence against the participant/i,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/fraud score/i)).toBeNull();
  });

  it("keeps failed submissions visible without pretending a response was recorded", async () => {
    const user = userEvent.setup();
    const onRespond = vi
      .fn()
      .mockRejectedValue(
        new Error("This check has changed. Refresh before trying again."),
      );
    render(
      <FraudGuardWorkspace
        cases={[example()]}
        mode="advisory"
        onRespond={onRespond}
      />,
    );
    await user.click(screen.getByRole("radio", { name: "I am not sure" }));
    await user.type(
      screen.getByLabelText("Anything else you want to say (optional)"),
      "Please contact me by text.",
    );
    await user.click(
      screen.getByRole("button", { name: "Record my response" }),
    );
    expect(screen.getByRole("alert").textContent).toContain("Refresh");
    expect(screen.queryByText(/Your response was recorded/)).toBeNull();
    expect(
      (
        screen.getByLabelText(
          "Anything else you want to say (optional)",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Please contact me by text.");
  });

  it("makes the demonstration interactive without network calls or live authority", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<FraudGuardDemo />);
    expect(
      screen.getByRole("heading", {
        name: "Synthetic demonstration — fictional records",
      }),
    ).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "I need more time" }));
    await user.click(
      screen.getByRole("button", { name: "Record my response" }),
    );
    expect(
      screen.getByText("Demonstration response recorded for this page only."),
    ).toBeTruthy();
    await user.click(
      screen.getByRole("radio", { name: "Reviewer perspective" }),
    );
    expect(
      screen.getByRole("heading", { name: "Record a human review" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Record my response" }),
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Reset fictional examples" }),
    );
    const history = screen.getByRole("region", { name: "Review history" });
    expect(
      within(history).getByText("No review has been recorded."),
    ).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("FraudGuard authenticated client", () => {
  it("does not replace an unavailable API with fictional records", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: "disabled" }), { status: 503 }),
        ),
    );
    render(<FraudGuardLiveClient />);
    await screen.findByRole("alert");
    expect(screen.getByRole("alert").textContent).toContain("unavailable");
    expect(screen.queryByText("DEMO-1001")).toBeNull();
    expect(screen.queryByText(/Synthetic demonstration/)).toBeNull();
  });

  it("sends no browser-selected tenant or actor with an invoice assessment", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            cases: [],
            mode: "advisory",
            actor: { canReview: false },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ case: example() }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<FraudGuardLiveClient />);
    await waitFor(() =>
      expect(
        screen.queryByText("Loading authorised payment checks…"),
      ).toBeNull(),
    );
    await user.type(screen.getByLabelText("Invoice ID"), "invoice_123");
    await user.click(screen.getByRole("button", { name: "Check invoice" }));
    await screen.findByText(/Invoice check completed/);
    expect(fetchMock.mock.calls[1][0]).toBe(
      "/api/fraudguard/invoices/invoice_123/assess",
    );
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });
    expect(fetchMock.mock.calls[1][1].body).toBe("{}");
    expect(fetchMock.mock.calls[1][1].headers).toMatchObject({
      "Content-Type": "application/json",
    });
  });
});
