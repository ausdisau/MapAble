import { createHash } from "node:crypto";

import { FraudGuardError } from "./config";
import type {
  FraudGuardFinding,
  InvoiceLineSnapshot,
  InvoiceSnapshot,
} from "./types";

export const FRAUDGUARD_RULES_VERSION = "2026-12-09.3";

/** BillingInvoice amounts are cents. The first invoice-assessment slice is AUD only. */
export function assertSupportedInvoiceCurrency(currency: string): void {
  if (currency !== "AUD") {
    throw new FraudGuardError(
      "UNSUPPORTED_INVOICE",
      422,
      "Invoice review currently supports AUD invoices. Ask the billing team to check this currency manually.",
    );
  }
}

function groupedInteger(value: bigint): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Format integer cents directly; never convert large computed totals to Number. */
function audAmount(cents: bigint): string {
  const absolute = cents < 0n ? -cents : cents;
  return `AUD ${cents < 0n ? "-" : ""}$${groupedInteger(absolute / 100n)}.${(absolute % 100n).toString().padStart(2, "0")}`;
}

function quantityAmount(value: bigint): string {
  const fraction = (value % 10000n)
    .toString()
    .padStart(4, "0")
    .replace(/0+$/, "");
  return `${groupedInteger(value / 10000n)}${fraction ? `.${fraction}` : ""}`;
}

function quantityWithUnit(value: bigint, unit: string): string {
  const pluralUnits: Record<string, string> = {
    hour: "hours",
    minute: "minutes",
    day: "days",
    unit: "units",
  };
  return `${quantityAmount(value)} ${value === 10000n ? unit : (pluralUnits[unit] ?? unit)}`;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/** The approval binds all assessed facts, including evidence and other allocations. */
export function invoiceDigest(snapshot: InvoiceSnapshot): string {
  return createHash("sha256")
    .update(canonical({ rulesVersion: FRAUDGUARD_RULES_VERSION, snapshot }))
    .digest("hex");
}

/** Exact decimal arithmetic. Unexpected precision is unresolved, never rounded away. */
export function quantityUnits(value: string): bigint | null {
  if (!/^\d{1,12}(?:\.\d{1,4})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, "0"));
}

function isServiceLine(line: InvoiceLineSnapshot): boolean {
  return (
    line.lineType === "worker_service" ||
    line.lineType === "provider_service" ||
    line.lineType === "transport"
  );
}

export function assessInvoice(snapshot: InvoiceSnapshot): FraudGuardFinding[] {
  assertSupportedInvoiceCurrency(snapshot.currency);
  const findings: FraudGuardFinding[] = [];
  function add(input: Omit<FraudGuardFinding, "id" | "ruleVersion">): void {
    findings.push({
      ...input,
      id: createHash("sha256")
        .update(
          `${FRAUDGUARD_RULES_VERSION}:${input.ruleCode}:${input.lineIds.join(",")}`,
        )
        .digest("hex")
        .slice(0, 24),
      ruleVersion: FRAUDGUARD_RULES_VERSION,
    });
  }

  if (snapshot.lines.length === 0) {
    add({
      ruleCode: "invoice_evidence_needed",
      title: "Invoice detail is missing",
      explanation: "There are no line items to check.",
      observed: "No line items",
      expected: "An itemised record of the charges",
      uncertainty: "This may be an incomplete draft or an import problem.",
      nextStep: "Ask the billing team to supply the itemised invoice.",
      evidenceIds: [],
      lineIds: [],
    });
  }

  const lineSum = snapshot.lines.reduce(
    (sum, line) => sum + BigInt(line.totalCents),
    0n,
  );
  if (lineSum !== BigInt(snapshot.subtotalCents)) {
    add({
      ruleCode: "subtotal_mismatch",
      title: "The line totals need reconciling",
      explanation:
        "The recorded subtotal differs from the sum of the invoice lines.",
      observed: `${audAmount(BigInt(snapshot.subtotalCents))} recorded`,
      expected: `${audAmount(lineSum)} from line items`,
      uncertainty:
        "A credit, amendment or import may not yet have been recorded consistently.",
      nextStep:
        "Reconcile the itemised invoice and any amendments before changing any financial record.",
      evidenceIds: [],
      lineIds: snapshot.lines.map((line) => line.id),
    });
  }
  const expectedTotal =
    BigInt(snapshot.subtotalCents) -
    BigInt(snapshot.discountCents) +
    BigInt(snapshot.platformFeeCents) +
    BigInt(snapshot.gstCents) +
    BigInt(snapshot.coPaymentCents) -
    BigInt(snapshot.creditCents);
  if (expectedTotal !== BigInt(snapshot.totalCents)) {
    add({
      ruleCode: "total_mismatch",
      title: "The invoice total needs reconciling",
      explanation:
        "The stored total differs from the recorded subtotal, fees, tax, co-payment, discount and credit.",
      observed: `${audAmount(BigInt(snapshot.totalCents))} recorded`,
      expected: `${audAmount(expectedTotal)} from the recorded components`,
      uncertainty:
        "The billing workflow may use a different allocation convention. This check does not establish an overpayment.",
      nextStep:
        "Confirm the calculation and funding split with the billing team.",
      evidenceIds: [],
      lineIds: [],
    });
  }

  for (const line of snapshot.lines) {
    // Credits, refunds, cancellations and non-service costs are not evidence of phantom care.
    if (line.totalCents >= 0 && line.unitAmountCents >= 0) {
      const quantity = quantityUnits(line.quantity);
      if (quantity === null) {
        add({
          ruleCode: "quantity_precision_unresolved",
          title: "The quantity needs clarification",
          explanation:
            "This quantity cannot be checked with the supported four-decimal calculation.",
          observed: line.quantity,
          expected: "A documented, interpretable quantity and unit",
          uncertainty:
            "Greater precision can be legitimate; no amount has been rounded or rejected.",
          nextStep: "Check the original quantity and rounding agreement.",
          evidenceIds: [],
          lineIds: [line.id],
        });
      } else {
        const expected =
          (quantity * BigInt(line.unitAmountCents) + 5000n) / 10000n;
        if (expected !== BigInt(line.totalCents)) {
          add({
            ruleCode: "line_arithmetic_mismatch",
            title: "A line calculation needs checking",
            explanation:
              "Quantity multiplied by the recorded unit price does not match the line total, using half-up cent rounding.",
            observed: audAmount(BigInt(line.totalCents)),
            expected: `${audAmount(expected)} (${quantityAmount(quantity)} × ${audAmount(BigInt(line.unitAmountCents))})`,
            uncertainty:
              "A different rounding convention, discount or adjustment may explain the difference.",
            nextStep:
              "Check the agreement and amend the billing record if needed.",
            evidenceIds: line.evidenceIds,
            lineIds: [line.id],
          });
        }
      }
    }
    if (
      isServiceLine(line) &&
      line.totalCents > 0 &&
      line.evidenceIds.length === 0
    ) {
      add({
        ruleCode: "service_evidence_needed",
        title: "Supporting evidence needs checking",
        explanation:
          "No evidence reference is linked to this service line in the records available to this check.",
        observed: "No linked evidence reference",
        expected:
          "Relevant service evidence, or a documented permitted exception",
        uncertainty:
          "Evidence may exist elsewhere. Missing evidence does not show that a service did not happen.",
        nextStep:
          "Ask for the relevant record using the participant's preferred communication method.",
        evidenceIds: [],
        lineIds: [line.id],
      });
    }
    if (line.validationStatus === "POLICY_REVIEW_REQUIRED") {
      add({
        ruleCode: "pricing_context_needed",
        title: "The applicable pricing terms need checking",
        explanation: "The billing system marked this line for policy review.",
        observed: `Policy version: ${line.policyVersionId ?? "not recorded"}`,
        expected:
          "The agreement and policy applicable on the service date, for this funding type and provider",
        uncertainty:
          "No price breach is inferred. Self-managed and private arrangements may have different rules.",
        nextStep:
          "Check the historical policy, unit, location, provider type and agreement. Do not use today's cap automatically.",
        evidenceIds: line.evidenceIds,
        lineIds: [line.id],
      });
    }
  }

  // Compare a concrete service allocation, not descriptions, item codes, invoice
  // numbers or overlapping times. Ambiguous allocation bases require context.
  const inactiveStatuses = new Set([
    "void",
    "cancelled",
    "credited",
    "refunded",
  ]);
  const allLines = [
    ...snapshot.lines.map((line) => ({
      ...line,
      invoiceId: snapshot.invoiceId,
      invoiceStatus: snapshot.status,
      invoiceCreditCents: snapshot.creditCents,
      invoiceAmendments: snapshot.amendments,
      invoiceHasAdjustmentLines: snapshot.lines.some(
        (item) =>
          item.totalCents < 0 ||
          item.lineType === "refund" ||
          item.lineType === "adjustment",
      ),
    })),
    ...snapshot.otherAllocations,
  ];
  function allocationContext(
    observed: string,
    lineIds: string[],
    evidenceIds: string[] = [],
  ): void {
    const orderedLineIds = [...lineIds].sort();
    if (
      findings.some(
        (finding) =>
          finding.ruleCode === "allocation_context_needed" &&
          JSON.stringify(finding.lineIds) === JSON.stringify(orderedLineIds),
      )
    )
      return;
    add({
      ruleCode: "allocation_context_needed",
      title: "The allocation comparison needs more context",
      explanation:
        "The available records do not establish comparable, unreversed service quantities for this allocation.",
      observed,
      expected:
        "Reconciled service quantities, billing components and amendments",
      uncertainty:
        "This is an incomplete comparison, not evidence of duplicate billing or a clearance.",
      nextStep:
        "Ask the billing team to reconcile the original service allocation and any split charges, credits or replacement invoices.",
      evidenceIds,
      lineIds: orderedLineIds,
    });
  }
  if (inactiveStatuses.has(snapshot.status)) {
    allocationContext(
      "This invoice is void, cancelled, credited or refunded.",
      snapshot.lines.map((line) => line.id),
    );
  } else if (snapshot.allocationSearchComplete) {
    const unlinked = snapshot.lines.filter(
      (line) =>
        isServiceLine(line) &&
        line.totalCents > 0 &&
        !snapshot.serviceRecords.some(
          (record) => record.id === line.serviceRecordId,
        ),
    );
    if (unlinked.length)
      allocationContext(
        "A matching service allocation was not available in this workspace.",
        unlinked.map((line) => line.id),
      );
    for (const record of snapshot.serviceRecords) {
      const related = allLines.filter(
        (line) => line.serviceRecordId === record.id,
      );
      const currentLineIds = related
        .filter((line) => line.invoiceId === snapshot.invoiceId)
        .map((line) => line.id);
      if (!currentLineIds.length) continue;
      const recorded = quantityUnits(record.quantity);
      if (
        recorded === null ||
        recorded <= 0n ||
        !["locked", "charged", "invoiced"].includes(record.status)
      ) {
        allocationContext(
          "The service record does not provide a settled, interpretable quantity.",
          currentLineIds,
          record.evidenceIds,
        );
        continue;
      }
      if (
        related.some(
          (line) =>
            line.totalCents < 0 ||
            line.lineType === "refund" ||
            line.lineType === "adjustment" ||
            line.invoiceCreditCents ||
            line.invoiceAmendments?.length ||
            line.invoiceHasAdjustmentLines ||
            (line.invoiceStatus && inactiveStatuses.has(line.invoiceStatus)),
        )
      ) {
        allocationContext(
          "A credit, adjustment, reversal or amendment affects a related invoice.",
          currentLineIds,
          record.evidenceIds,
        );
        continue;
      }
      const serviceLines = related.filter(
        (line) => isServiceLine(line) && line.totalCents > 0,
      );
      if (
        serviceLines.some(
          (line) =>
            !line.recipientId ||
            !record.workerOrProviderId ||
            line.recipientId !== record.workerOrProviderId ||
            line.unit !== record.unit ||
            line.supportItemCode !== record.supportItemCode ||
            quantityUnits(line.quantity) === null,
        )
      ) {
        allocationContext(
          "The recipient, item, unit or quantity basis could not be matched to the service record.",
          currentLineIds,
          record.evidenceIds,
        );
        continue;
      }
      const groups = new Map<string, typeof allLines>();
      for (const line of serviceLines) {
        // Component charges and different workers/rates have distinct allocation
        // bases. Never sum them into one worker's recorded hours.
        const key = JSON.stringify([
          line.recipientId,
          line.lineType,
          line.unitAmountCents,
        ]);
        groups.set(key, [...(groups.get(key) ?? []), line]);
      }
      for (const lines of groups.values()) {
        if (
          lines.length < 2 ||
          !lines.some((line) => line.invoiceId === snapshot.invoiceId)
        )
          continue;
        const allocated = lines.reduce(
          (sum, line) => sum + quantityUnits(line.quantity)!,
          0n,
        );
        if (allocated <= recorded) continue;
        if (new Set(lines.map((line) => line.invoiceId)).size < lines.length) {
          // The existing billing generator can legitimately use quantity=1 for
          // several component buckets on one invoice. Their sum is not hours.
          allocationContext(
            "Several component lines on one invoice need their allocation basis reconciled.",
            currentLineIds,
            record.evidenceIds,
          );
          continue;
        }
        add({
          ruleCode: "possible_repeated_allocation",
          title: "A service allocation may have been counted more than once",
          explanation:
            "Positive lines on separate invoices for the same service record, recipient, item, unit, charge type and rate add up to more than the recorded quantity.",
          observed: `${quantityWithUnit(allocated, record.unit)} allocated across ${lines.length} invoices`,
          expected: `${quantityWithUnit(recorded, record.unit)} in the referenced service record`,
          uncertainty:
            "A replacement invoice, group arrangement or corrected service record may still explain this. Several claims against one invoice are not treated as duplicates.",
          nextStep:
            "Reconcile the service allocation, credits and amendments with an independent reviewer.",
          evidenceIds: record.evidenceIds,
          lineIds: lines
            .filter((line) => line.invoiceId === snapshot.invoiceId)
            .map((line) => line.id)
            .sort(),
        });
      }
    }
  }
  if (!snapshot.allocationSearchComplete) {
    add({
      ruleCode: "allocation_search_incomplete",
      title: "The allocation check is incomplete",
      explanation:
        "The number of related allocation lines exceeded this check's bounded search.",
      observed: "Partial search",
      expected: "A complete reconciliation of related allocations",
      uncertainty: "An unflagged allocation is not a clearance.",
      nextStep:
        "Ask the billing team to reconcile the related service records.",
      evidenceIds: [],
      lineIds: [],
    });
  }
  if (snapshot.disputed) {
    add({
      ruleCode: "service_disputed",
      title: "A concern has already been raised",
      explanation:
        "The billing record contains an unresolved dispute indicator.",
      observed: "Dispute recorded",
      expected: "A fair review that hears the participant and provider",
      uncertainty:
        "A dispute is a report to investigate, not a finding of dishonesty.",
      nextStep:
        "Contact the participant in their preferred way and maintain a separate support-continuity plan.",
      evidenceIds: [],
      lineIds: [],
    });
  }
  return findings;
}
