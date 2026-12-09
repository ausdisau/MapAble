/** Minimal payment evidence. Never include provider payloads or customer metadata. */
export interface NormalizedPaymentObservation {
  tenantId: string;
  organisationId: string;
  source: "stripe" | "paypal";
  environment: "sandbox";
  accountId: string;
  externalEventId: string;
  externalObjectId: string;
  eventType: string;
  occurredAt: Date;
  amountMinor?: number;
  currency?: string;
  paymentStatus?: "succeeded" | "failed" | "disputed" | "refunded" | "pending";
  rawPayloadHash: string;
  verification: "provider_signature";
  connectionId?: string;
}

/** Resolved from server configuration, never from incoming event metadata. */
export interface PaymentWebhookBinding {
  tenantId: string;
  organisationId: string;
  accountId: string;
  environment: "sandbox";
}

export interface StripeWebhookBinding extends PaymentWebhookBinding {
  webhookSecret: string;
  accountScope: "platform" | "connected";
}

export interface PayPalWebhookBinding extends PaymentWebhookBinding {
  webhookId: string;
}
