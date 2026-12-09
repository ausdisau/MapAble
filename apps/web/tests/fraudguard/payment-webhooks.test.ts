import { generateKeyPairSync, sign } from "node:crypto";

import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  ingest: vi.fn(),
  loadCertificateKey: vi.fn(),
}));
vi.mock("@/lib/fraudguard/payment-ingestion", () => ({
  ingestPaymentObservation: mocks.ingest,
}));
vi.mock("@/lib/fraudguard/payments/paypal", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/fraudguard/payments/paypal")>();
  return {
    ...actual,
    verifyAndNormalizePayPalPayment: (
      raw: string,
      headers: Headers,
      binding: import("@/lib/fraudguard/payments/types").PayPalWebhookBinding,
    ) =>
      actual.verifyAndNormalizePayPalPayment(raw, headers, binding, {
        loadCertificateKey: mocks.loadCertificateKey,
      }),
  };
});

import { POST as paypalPost } from "@/app/api/fraudguard/webhooks/paypal/route";
import { POST as stripePost } from "@/app/api/fraudguard/webhooks/stripe/route";
import { paypalBodyCrc32 } from "@/lib/fraudguard/payments/paypal";
import { MAX_PAYMENT_WEBHOOK_BYTES } from "@/lib/fraudguard/payments/validation";

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const secret = "whsec_fraudguard_route_test_only";
const webhookId = "WH-SUBSCRIPTION-TEST";

function stripeRequest(
  overrides: Record<string, unknown> = {},
  timestamp = Math.floor(Date.now() / 1000),
) {
  const body = JSON.stringify({
    id: "evt_route_test",
    object: "event",
    type: "payment_intent.succeeded",
    livemode: false,
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: "pi_test",
        object: "payment_intent",
        amount_received: 100,
        currency: "aud",
        metadata: { tenantId: "wrong_tenant" },
      },
    },
    ...overrides,
  });
  return new Request("https://example.invalid/api/fraudguard/webhooks/stripe", {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "stripe-signature": Stripe.webhooks.generateTestHeaderString({
        payload: body,
        secret,
        timestamp,
      }),
    },
  });
}

function paypalRequest(
  certUrl = "https://api.sandbox.paypal.com/v1/notifications/certs/CERT-test",
) {
  const body = JSON.stringify({
    id: "WH-EVENT-123",
    event_type: "PAYMENT.CAPTURE.COMPLETED",
    create_time: new Date().toISOString(),
    resource: {
      id: "CAPTURE123",
      amount: { value: "1.00", currency_code: "AUD" },
      payee: { merchant_id: "MERCHANT12345" },
      custom_id: "wrong_tenant",
    },
  });
  const timestamp = new Date().toISOString();
  const message = `transmission-123|${timestamp}|${webhookId}|${paypalBodyCrc32(body)}`;
  return new Request("https://example.invalid/api/fraudguard/webhooks/paypal", {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "paypal-transmission-id": "transmission-123",
      "paypal-transmission-time": timestamp,
      "paypal-cert-url": certUrl,
      "paypal-auth-algo": "SHA256withRSA",
      "paypal-transmission-sig": sign(
        "RSA-SHA256",
        Buffer.from(message),
        keys.privateKey,
      ).toString("base64"),
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.ingest.mockResolvedValue({ duplicate: false });
  mocks.loadCertificateKey.mockResolvedValue(keys.publicKey);
  const env = {
    MAPABLE_FRAUDGUARD_MODE: "advisory",
    MAPABLE_FRAUDGUARD_PAYMENT_OBSERVATION_ENABLED: "true",
    MAPABLE_FRAUDGUARD_PAYMENTS_ENVIRONMENT: "sandbox",
    MAPABLE_FRAUDGUARD_STRIPE_TENANT_ID: "tenant_bound",
    MAPABLE_FRAUDGUARD_STRIPE_ORGANISATION_ID: "org_bound",
    MAPABLE_FRAUDGUARD_STRIPE_ACCOUNT_ID: "acct_bound",
    MAPABLE_FRAUDGUARD_STRIPE_ACCOUNT_SCOPE: "platform",
    MAPABLE_FRAUDGUARD_STRIPE_WEBHOOK_SECRET: secret,
    MAPABLE_FRAUDGUARD_PAYPAL_TENANT_ID: "tenant_bound",
    MAPABLE_FRAUDGUARD_PAYPAL_ORGANISATION_ID: "org_bound",
    MAPABLE_FRAUDGUARD_PAYPAL_MERCHANT_ID: "MERCHANT12345",
    MAPABLE_FRAUDGUARD_PAYPAL_WEBHOOK_ID: webhookId,
  };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
});
afterEach(() => vi.unstubAllEnvs());

describe("FraudGuard payment webhook boundaries", () => {
  it("does not store or fetch when observation mode is disabled", async () => {
    vi.stubEnv("MAPABLE_FRAUDGUARD_MODE", "off");
    expect((await stripePost(stripeRequest())).status).toBe(404);
    expect((await paypalPost(paypalRequest())).status).toBe(404);
    expect(mocks.ingest).not.toHaveBeenCalled();
    expect(mocks.loadCertificateKey).not.toHaveBeenCalled();
  });

  it("persists only a verified, minimally normalized and server-scoped observation", async () => {
    expect((await stripePost(stripeRequest())).status).toBe(200);
    expect((await paypalPost(paypalRequest())).status).toBe(200);
    expect(mocks.ingest).toHaveBeenCalledTimes(2);
    for (const [observation] of mocks.ingest.mock.calls) {
      expect(observation).toMatchObject({
        tenantId: "tenant_bound",
        organisationId: "org_bound",
        environment: "sandbox",
        amountMinor: 100,
      });
      expect(JSON.stringify(observation)).not.toContain("wrong_tenant");
    }
  });

  it("rejects replayed expired signatures and live mode before storage", async () => {
    expect(
      (await stripePost(stripeRequest({}, Math.floor(Date.now() / 1000) - 301)))
        .status,
    ).toBe(400);
    expect((await stripePost(stripeRequest({ livemode: true }))).status).toBe(
      403,
    );
    expect(
      (await stripePost(stripeRequest({ account: "acct_other" }))).status,
    ).toBe(403);
    expect(mocks.ingest).not.toHaveBeenCalled();
  });

  it("rejects PayPal SSRF certificates before fetching or storage", async () => {
    expect(
      (
        await paypalPost(
          paypalRequest("https://169.254.169.254/latest/meta-data"),
        )
      ).status,
    ).toBe(400);
    expect(mocks.loadCertificateKey).not.toHaveBeenCalled();
    expect(mocks.ingest).not.toHaveBeenCalled();
  });

  it("returns retryable failure when durable ingestion fails, without echoing details", async () => {
    mocks.ingest.mockRejectedValueOnce(
      new Error("database secret and private payload"),
    );
    const response = await stripePost(stripeRequest());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      received: false,
      code: "PAYMENT_OBSERVATION_UNAVAILABLE",
    });
  });

  it("bounds payloads without trusting the declared content length", async () => {
    const request = new Request(
      "https://example.invalid/api/fraudguard/webhooks/stripe",
      {
        method: "POST",
        body: "x".repeat(MAX_PAYMENT_WEBHOOK_BYTES + 1),
        headers: { "content-type": "application/json", "content-length": "1" },
      },
    );
    expect((await stripePost(request)).status).toBe(413);
    expect(mocks.ingest).not.toHaveBeenCalled();
  });

  it("returns success for a verified unsupported event without storing it", async () => {
    const response = await stripePost(
      stripeRequest({ type: "checkout.session.completed" }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ignored: true });
    expect(mocks.ingest).not.toHaveBeenCalled();
  });
});
