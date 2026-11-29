import { createHash } from "node:crypto";
import { z } from "zod";

export const fundingTypes = [
  "private_pay",
  "ndis_self_managed",
  "ndis_plan_managed",
  "ndis_agency_managed",
] as const;
export type Funding = (typeof fundingTypes)[number];
export type OperationKind = "checkout" | "xero" | "handoff";
export type Role = "intake" | "participant_review" | "finance";
export type AuditActor = Role | "stripe_test_webhook";

const syntheticRef = z.string().regex(/^demo-[a-z0-9][a-z0-9-]{0,67}$/);
export const invoiceId = z.uuid();
export const invoiceInput = z.strictObject({
  sourceRef: syntheticRef,
  sourceVersion: z.number().int().min(1).max(2147483647),
  funding: z.enum(fundingTypes),
  amountCents: z.number().int().min(100).max(1000000),
  agreementRef: syntheticRef,
  evidenceRef: syntheticRef,
});
export const reviewInput = z.strictObject({
  reviewRef: syntheticRef,
  invoiceDigest: z.string().regex(/^[a-f0-9]{64}$/),
  decision: z.enum(["approve_for_processing", "dispute"]),
});
export type InvoiceInput = z.infer<typeof invoiceInput>;
export type ReviewInput = z.infer<typeof reviewInput>;

export class SandboxError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export function collectionPath(funding: Funding) {
  switch (funding) {
    case "private_pay":
    case "ndis_self_managed":
      return "checkout";
    case "ndis_plan_managed":
      return "plan_manager_handoff";
    case "ndis_agency_managed":
      return "provider_claim_handoff";
  }
}

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export function canonicalJson(value: JsonValue): string {
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalJson).join(",") + "]";
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key]));
    return "{" + entries.join(",") + "}";
  }
  return JSON.stringify(value);
}

export function invoiceDigest(input: InvoiceInput): string {
  return createHash("sha256").update(canonicalJson(input)).digest("hex");
}
