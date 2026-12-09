import Stripe from "stripe";

import type {
  NormalizedPaymentObservation,
  StripeWebhookBinding,
} from "./types";
import {
  amountMinor,
  currencyCode,
  eventDate,
  identifier,
  MAX_PAYMENT_WEBHOOK_BYTES,
  objectValue,
  payloadHash,
  PaymentWebhookError,
} from "./validation";

const EVENT_STATUS: Record<
  string,
  NonNullable<NormalizedPaymentObservation["paymentStatus"]>
> = {
  "payment_intent.succeeded": "succeeded",
  "payment_intent.payment_failed": "failed",
  "payment_intent.processing": "pending",
  "charge.dispute.created": "disputed",
  "charge.refunded": "refunded",
};

/** Signature-only SDK API: no Stripe API key or financial API client is required. */
export function verifyAndNormalizeStripePayment(
  rawBody: string,
  signature: string | null,
  binding: StripeWebhookBinding,
): NormalizedPaymentObservation | null {
  if (binding.environment !== "sandbox")
    throw new PaymentWebhookError("PAYMENT_LIVE_MODE_DENIED", 403);
  if (Buffer.byteLength(rawBody, "utf8") > MAX_PAYMENT_WEBHOOK_BYTES)
    throw new PaymentWebhookError("PAYMENT_PAYLOAD_TOO_LARGE", 413);
  if (!signature || signature.length > 4096)
    throw new PaymentWebhookError("PAYMENT_SIGNATURE_INVALID");

  let event: Stripe.Event;
  try {
    // Keep the SDK's 300-second signature tolerance; do not disable replay checks.
    event = Stripe.webhooks.constructEvent(
      rawBody,
      signature,
      binding.webhookSecret,
      300,
    );
  } catch {
    throw new PaymentWebhookError("PAYMENT_SIGNATURE_INVALID");
  }
  if (event.livemode !== false)
    throw new PaymentWebhookError("PAYMENT_LIVE_MODE_DENIED", 403);
  if (event.object !== "event" || !identifier(event.id).startsWith("evt_"))
    throw new PaymentWebhookError("PAYMENT_EVENT_INVALID");
  if (
    binding.accountScope === "connected"
      ? event.account !== binding.accountId
      : event.account !== undefined
  ) {
    throw new PaymentWebhookError("PAYMENT_ACCOUNT_MISMATCH", 403);
  }
  const context = (event as unknown as Record<string, unknown>).context;
  if (context !== undefined && context !== binding.accountId)
    throw new PaymentWebhookError("PAYMENT_ACCOUNT_MISMATCH", 403);
  const status = Object.hasOwn(EVENT_STATUS, event.type)
    ? EVENT_STATUS[event.type]
    : undefined;
  if (!status) return null;
  const resource = objectValue(event.data.object);
  if (resource.livemode !== undefined && resource.livemode !== false)
    throw new PaymentWebhookError("PAYMENT_LIVE_MODE_DENIED", 403);
  const value =
    event.type === "charge.refunded"
      ? resource.amount_refunded
      : event.type === "payment_intent.succeeded"
        ? resource.amount_received
        : resource.amount;
  if (!Number.isSafeInteger(event.created) || event.created < 0)
    throw new PaymentWebhookError("PAYMENT_EVENT_TIME_INVALID");

  return {
    tenantId: binding.tenantId,
    organisationId: binding.organisationId,
    source: "stripe",
    environment: "sandbox",
    accountId: binding.accountId,
    externalEventId: event.id,
    externalObjectId: identifier(resource.id),
    eventType: event.type,
    occurredAt: eventDate(event.created * 1000),
    amountMinor: amountMinor(value),
    currency: currencyCode(resource.currency),
    paymentStatus: status,
    rawPayloadHash: payloadHash(rawBody),
    verification: "provider_signature",
  };
}
