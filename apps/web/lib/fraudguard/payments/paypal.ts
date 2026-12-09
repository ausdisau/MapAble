import { verify, X509Certificate, type KeyObject } from "node:crypto";

import type {
  NormalizedPaymentObservation,
  PayPalWebhookBinding,
} from "./types";
import {
  currencyCode,
  decimalAmountMinor,
  eventDate,
  identifier,
  objectValue,
  parsePaymentBody,
  payloadHash,
  PaymentWebhookError,
} from "./validation";

const CERTIFICATE_MAX_BYTES = 16 * 1024;
const CERTIFICATE_CACHE_LIMIT = 32;
const CERTIFICATE_CACHE_TTL_MS = 60 * 60 * 1000;
// Permit PayPal's documented three-day delivery retry window, with a buffer.
const MAX_TRANSMISSION_AGE_MS = 4 * 24 * 60 * 60 * 1000;
const certificateCache = new Map<
  string,
  { key: KeyObject; expiresAt: number }
>();

const EVENT_STATUS: Record<
  string,
  NonNullable<NormalizedPaymentObservation["paymentStatus"]>
> = {
  "PAYMENT.CAPTURE.COMPLETED": "succeeded",
  "PAYMENT.CAPTURE.PENDING": "pending",
  "PAYMENT.CAPTURE.DECLINED": "failed",
  "PAYMENT.CAPTURE.DENIED": "failed",
  "PAYMENT.CAPTURE.REFUNDED": "refunded",
  "CUSTOMER.DISPUTE.CREATED": "disputed",
};

/** Only PayPal's sandbox certificate origin and certificate resource are allowed. */
export function paypalSandboxCertificateUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PaymentWebhookError("PAYPAL_CERTIFICATE_URL_INVALID");
  }
  if (
    url.protocol !== "https:" ||
    !["api.sandbox.paypal.com", "api-m.sandbox.paypal.com"].includes(
      url.hostname,
    ) ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    !/^\/v1\/notifications\/certs\/CERT-[A-Za-z0-9-]{1,128}$/.test(url.pathname)
  ) {
    throw new PaymentWebhookError("PAYPAL_CERTIFICATE_URL_INVALID");
  }
  return url.toString();
}

/** HTTPS retrieval is restricted before fetching, and redirects are never followed. */
export async function loadPayPalCertificateKey(
  url: string,
  now = Date.now(),
): Promise<KeyObject> {
  const verifiedUrl = paypalSandboxCertificateUrl(url);
  const cached = certificateCache.get(verifiedUrl);
  if (cached && cached.expiresAt > now) return cached.key;
  certificateCache.delete(verifiedUrl);

  let response: Response;
  try {
    response = await fetch(verifiedUrl, {
      method: "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new PaymentWebhookError("PAYPAL_CERTIFICATE_UNAVAILABLE", 503);
  }
  if (!response.ok || !response.body)
    throw new PaymentWebhookError("PAYPAL_CERTIFICATE_UNAVAILABLE", 503);
  const mime = response.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (
    !mime ||
    ![
      "application/x-pem-file",
      "application/pkix-cert",
      "application/x-x509-ca-cert",
      "application/octet-stream",
      "text/plain",
    ].includes(mime)
  ) {
    await response.body.cancel();
    throw new PaymentWebhookError("PAYPAL_CERTIFICATE_INVALID");
  }
  const contentLength = response.headers.get("content-length");
  if (
    contentLength &&
    (!/^\d+$/.test(contentLength) ||
      Number(contentLength) > CERTIFICATE_MAX_BYTES)
  ) {
    await response.body.cancel();
    throw new PaymentWebhookError("PAYPAL_CERTIFICATE_INVALID");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > CERTIFICATE_MAX_BYTES) {
        await reader.cancel();
        throw new PaymentWebhookError("PAYPAL_CERTIFICATE_INVALID");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof PaymentWebhookError) throw error;
    throw new PaymentWebhookError("PAYPAL_CERTIFICATE_UNAVAILABLE", 503);
  } finally {
    reader.releaseLock();
  }

  try {
    const certificate = new X509Certificate(Buffer.concat(chunks));
    const expiresAt = Date.parse(certificate.validTo);
    if (
      Date.parse(certificate.validFrom) > now ||
      expiresAt <= now ||
      certificate.publicKey.asymmetricKeyType !== "rsa"
    ) {
      throw new Error("Invalid certificate validity or algorithm");
    }
    if (certificateCache.size >= CERTIFICATE_CACHE_LIMIT) {
      const oldest = certificateCache.keys().next().value;
      if (oldest) certificateCache.delete(oldest);
    }
    certificateCache.set(verifiedUrl, {
      key: certificate.publicKey,
      expiresAt: Math.min(expiresAt, now + CERTIFICATE_CACHE_TTL_MS),
    });
    return certificate.publicKey;
  } catch {
    throw new PaymentWebhookError("PAYPAL_CERTIFICATE_INVALID");
  }
}

/** PayPal signs a CRC32 of the exact UTF-8 body, not re-serialized JSON. */
export function paypalBodyCrc32(rawBody: string): number {
  let crc = 0xffffffff;
  for (const byte of Buffer.from(rawBody, "utf8")) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface PayPalVerificationDependencies {
  now?: number;
  loadCertificateKey?: (url: string, now: number) => Promise<KeyObject>;
}

export async function verifyPayPalPaymentSignature(
  rawBody: string,
  headers: Headers,
  binding: PayPalWebhookBinding,
  dependencies: PayPalVerificationDependencies = {},
): Promise<void> {
  if (binding.environment !== "sandbox" || binding.webhookId === "WEBHOOK_ID") {
    throw new PaymentWebhookError("PAYMENT_LIVE_MODE_DENIED", 403);
  }
  const transmissionId = headers.get("paypal-transmission-id");
  const transmissionTime = headers.get("paypal-transmission-time");
  const signature = headers.get("paypal-transmission-sig");
  const certUrl = headers.get("paypal-cert-url");
  if (
    headers.get("paypal-auth-algo") !== "SHA256withRSA" ||
    !transmissionId ||
    !/^[A-Za-z0-9-]{1,128}$/.test(transmissionId) ||
    !transmissionTime ||
    !signature ||
    signature.length > 4096 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(signature) ||
    !certUrl
  ) {
    throw new PaymentWebhookError("PAYMENT_SIGNATURE_INVALID");
  }
  const now = dependencies.now ?? Date.now();
  const sentAt = Date.parse(transmissionTime);
  if (
    !Number.isFinite(sentAt) ||
    sentAt > now + 300_000 ||
    now - sentAt > MAX_TRANSMISSION_AGE_MS
  ) {
    throw new PaymentWebhookError("PAYMENT_SIGNATURE_EXPIRED");
  }
  // Validate even when a certificate loader is injected by a test harness.
  const url = paypalSandboxCertificateUrl(certUrl);
  const key = await (
    dependencies.loadCertificateKey ?? loadPayPalCertificateKey
  )(url, now);
  const message = `${transmissionId}|${transmissionTime}|${binding.webhookId}|${paypalBodyCrc32(rawBody)}`;
  if (
    key.asymmetricKeyType !== "rsa" ||
    !verify(
      "RSA-SHA256",
      Buffer.from(message, "utf8"),
      key,
      Buffer.from(signature, "base64"),
    )
  ) {
    throw new PaymentWebhookError("PAYMENT_SIGNATURE_INVALID");
  }
}

export async function verifyAndNormalizePayPalPayment(
  rawBody: string,
  headers: Headers,
  binding: PayPalWebhookBinding,
  dependencies: PayPalVerificationDependencies = {},
): Promise<NormalizedPaymentObservation | null> {
  // Parsing here validates shape/size only; nothing is trusted or persisted yet.
  const event = parsePaymentBody(rawBody);
  await verifyPayPalPaymentSignature(rawBody, headers, binding, dependencies);
  const externalEventId = identifier(event.id);
  const eventType =
    typeof event.event_type === "string" ? event.event_type : "";
  const status = Object.hasOwn(EVENT_STATUS, eventType)
    ? EVENT_STATUS[eventType]
    : undefined;
  if (!status) return null;
  const resource = objectValue(event.resource);
  const dispute = eventType === "CUSTOMER.DISPUTE.CREATED";
  if (dispute) {
    const transactions = resource.disputed_transactions;
    if (
      !Array.isArray(transactions) ||
      !transactions.length ||
      transactions.some((transaction) => {
        const seller = objectValue(objectValue(transaction).seller);
        return seller.merchant_id !== binding.accountId;
      })
    ) {
      throw new PaymentWebhookError("PAYMENT_ACCOUNT_MISMATCH", 403);
    }
  } else if (objectValue(resource.payee).merchant_id !== binding.accountId) {
    // Missing merchant evidence is not replaced with a custom_id or email guess.
    throw new PaymentWebhookError("PAYMENT_ACCOUNT_MISMATCH", 403);
  }
  const amount = objectValue(
    dispute ? resource.dispute_amount : resource.amount,
  );
  const currency = currencyCode(amount.currency_code);
  return {
    tenantId: binding.tenantId,
    organisationId: binding.organisationId,
    source: "paypal",
    environment: "sandbox",
    accountId: binding.accountId,
    externalEventId,
    externalObjectId: identifier(dispute ? resource.dispute_id : resource.id),
    eventType,
    occurredAt: eventDate(event.create_time, dependencies.now),
    amountMinor: decimalAmountMinor(amount.value, currency),
    currency,
    paymentStatus: status,
    rawPayloadHash: payloadHash(rawBody),
    verification: "provider_signature",
  };
}
