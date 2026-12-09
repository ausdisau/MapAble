import { createHash } from "node:crypto";

export const MAX_PAYMENT_WEBHOOK_BYTES = 256 * 1024;

export class PaymentWebhookError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number = 400,
  ) {
    super(code);
    this.name = "PaymentWebhookError";
  }
}

export function objectValue(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new PaymentWebhookError("PAYMENT_EVENT_INVALID");
  }
  return value as Record<string, unknown>;
}

export function identifier(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value)
  ) {
    throw new PaymentWebhookError("PAYMENT_IDENTIFIER_INVALID");
  }
  return value;
}

export function amountMinor(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new PaymentWebhookError("PAYMENT_AMOUNT_INVALID");
  }
  return value;
}

export function currencyCode(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z]{3}$/.test(value)) {
    throw new PaymentWebhookError("PAYMENT_CURRENCY_INVALID");
  }
  return value.toUpperCase();
}

/** Explicit initial currency support; no floating-point monetary conversion. */
export function decimalAmountMinor(value: unknown, currency: string): number {
  const scale =
    currency === "JPY"
      ? 0
      : [
            "AUD",
            "USD",
            "EUR",
            "GBP",
            "NZD",
            "CAD",
            "SGD",
            "HKD",
            "CHF",
          ].includes(currency)
        ? 2
        : undefined;
  if (scale === undefined) {
    throw new PaymentWebhookError("PAYMENT_CURRENCY_UNSUPPORTED");
  }
  if (
    typeof value !== "string" ||
    value.length > 30 ||
    !/^\d+(?:\.\d+)?$/.test(value)
  ) {
    throw new PaymentWebhookError("PAYMENT_AMOUNT_INVALID");
  }
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > scale) {
    throw new PaymentWebhookError("PAYMENT_AMOUNT_PRECISION_INVALID");
  }
  const minor =
    BigInt(whole) * BigInt(10 ** scale) +
    BigInt(fraction.padEnd(scale, "0") || "0");
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new PaymentWebhookError("PAYMENT_AMOUNT_INVALID");
  }
  return Number(minor);
}

export function payloadHash(rawBody: string): string {
  return createHash("sha256").update(rawBody, "utf8").digest("hex");
}

export function parsePaymentBody(rawBody: string): Record<string, unknown> {
  if (Buffer.byteLength(rawBody, "utf8") > MAX_PAYMENT_WEBHOOK_BYTES) {
    throw new PaymentWebhookError("PAYMENT_PAYLOAD_TOO_LARGE", 413);
  }
  try {
    return objectValue(JSON.parse(rawBody));
  } catch (error) {
    if (error instanceof PaymentWebhookError) throw error;
    throw new PaymentWebhookError("PAYMENT_EVENT_INVALID");
  }
}

export function eventDate(value: unknown, now = Date.now()): Date {
  if (typeof value !== "string" && typeof value !== "number") {
    throw new PaymentWebhookError("PAYMENT_EVENT_TIME_INVALID");
  }
  const date = new Date(value);
  if (
    !Number.isFinite(date.getTime()) ||
    date.getTime() < 0 ||
    date.getTime() > now + 300_000
  ) {
    throw new PaymentWebhookError("PAYMENT_EVENT_TIME_INVALID");
  }
  return date;
}

/** Limit the stream before allocating or parsing a potentially untrusted payload. */
export async function readPaymentWebhookBody(
  request: Request,
): Promise<string> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    throw new PaymentWebhookError("PAYMENT_CONTENT_TYPE_INVALID", 415);
  }
  const declaredSize = request.headers.get("content-length");
  if (
    declaredSize &&
    (!/^\d+$/.test(declaredSize) ||
      Number(declaredSize) > MAX_PAYMENT_WEBHOOK_BYTES)
  ) {
    throw new PaymentWebhookError("PAYMENT_PAYLOAD_TOO_LARGE", 413);
  }
  if (!request.body) throw new PaymentWebhookError("PAYMENT_EVENT_INVALID");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PAYMENT_WEBHOOK_BYTES) {
        await reader.cancel();
        throw new PaymentWebhookError("PAYMENT_PAYLOAD_TOO_LARGE", 413);
      }
      chunks.push(value);
    }
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      Buffer.concat(chunks),
    );
  } catch (error) {
    if (error instanceof PaymentWebhookError) throw error;
    throw new PaymentWebhookError("PAYMENT_EVENT_INVALID");
  } finally {
    reader.releaseLock();
  }
}

export function paymentWebhookFailure(error: unknown): Response {
  // Never return payloads, signatures, secrets or SDK/network exception messages.
  const known = error instanceof PaymentWebhookError;
  return Response.json(
    {
      received: false,
      code: known ? error.code : "PAYMENT_OBSERVATION_UNAVAILABLE",
    },
    {
      status: known ? error.status : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
