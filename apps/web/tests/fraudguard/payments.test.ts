import { generateKeyPairSync, sign } from "node:crypto";

import Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  paypalWebhookBinding,
  stripeWebhookBinding,
} from "@/lib/fraudguard/payments/config";
import {
  loadPayPalCertificateKey,
  paypalBodyCrc32,
  paypalSandboxCertificateUrl,
  verifyAndNormalizePayPalPayment,
} from "@/lib/fraudguard/payments/paypal";
import { verifyAndNormalizeStripePayment } from "@/lib/fraudguard/payments/stripe";
import type {
  PayPalWebhookBinding,
  StripeWebhookBinding,
} from "@/lib/fraudguard/payments/types";
import {
  decimalAmountMinor,
  MAX_PAYMENT_WEBHOOK_BYTES,
} from "@/lib/fraudguard/payments/validation";

const stripeBinding: StripeWebhookBinding = {
  tenantId: "tenant_owned",
  organisationId: "org_owned",
  accountId: "acct_owned",
  environment: "sandbox",
  accountScope: "platform",
  webhookSecret: "whsec_fraudguard_unit_test_only",
};
const paypalBinding: PayPalWebhookBinding = {
  tenantId: "tenant_owned",
  organisationId: "org_owned",
  accountId: "MERCHANT12345",
  environment: "sandbox",
  webhookId: "WH-SUBSCRIPTION-TEST",
};
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const certUrl =
  "https://api.sandbox.paypal.com/v1/notifications/certs/CERT-test-123";

function stripeEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: "evt_test_one",
    object: "event",
    type: "payment_intent.succeeded",
    livemode: false,
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: "pi_test_one",
        object: "payment_intent",
        amount_received: 1234,
        currency: "aud",
        livemode: false,
        metadata: {
          tenantId: "tenant_attacker",
          organisationId: "org_attacker",
          email: "private@example.invalid",
          ndisNumber: "do-not-store",
        },
      },
    },
    ...overrides,
  };
}

function stripeHeader(body: string, timestamp = Math.floor(Date.now() / 1000)) {
  return Stripe.webhooks.generateTestHeaderString({
    payload: body,
    secret: stripeBinding.webhookSecret,
    timestamp,
  });
}

function paypalEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: "WH-EVENT-123",
    event_type: "PAYMENT.CAPTURE.COMPLETED",
    create_time: new Date().toISOString(),
    resource: {
      id: "CAPTURE123",
      amount: { value: "12.34", currency_code: "AUD" },
      payee: {
        merchant_id: paypalBinding.accountId,
        email_address: "private@example.invalid",
      },
      custom_id: "tenant_attacker",
      invoice_id: "invoice_attacker",
    },
    ...overrides,
  };
}

function paypalHeaders(body: string, sentAt = new Date().toISOString()) {
  const transmissionId = "transmission-test-123";
  const message = `${transmissionId}|${sentAt}|${paypalBinding.webhookId}|${paypalBodyCrc32(body)}`;
  return new Headers({
    "paypal-transmission-id": transmissionId,
    "paypal-transmission-time": sentAt,
    "paypal-auth-algo": "SHA256withRSA",
    "paypal-cert-url": certUrl,
    "paypal-transmission-sig": sign(
      "RSA-SHA256",
      Buffer.from(message),
      keys.privateKey,
    ).toString("base64"),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("FraudGuard Stripe observations", () => {
  it("verifies the raw signature and takes tenant scope only from server binding", () => {
    const body = JSON.stringify(stripeEvent());
    const result = verifyAndNormalizeStripePayment(
      body,
      stripeHeader(body),
      stripeBinding,
    );
    expect(result).toMatchObject({
      source: "stripe",
      environment: "sandbox",
      tenantId: "tenant_owned",
      organisationId: "org_owned",
      amountMinor: 1234,
      currency: "AUD",
      externalEventId: "evt_test_one",
    });
    expect(result?.rawPayloadHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(result)).not.toMatch(
      /tenant_attacker|org_attacker|private@|ndisNumber|metadata/,
    );
  });

  it("rejects forged, expired, missing and changed-body signatures", () => {
    const body = JSON.stringify(stripeEvent());
    expect(() =>
      verifyAndNormalizeStripePayment(body, null, stripeBinding),
    ).toThrow("PAYMENT_SIGNATURE_INVALID");
    expect(() =>
      verifyAndNormalizeStripePayment(body, "t=1,v1=invalid", stripeBinding),
    ).toThrow("PAYMENT_SIGNATURE_INVALID");
    expect(() =>
      verifyAndNormalizeStripePayment(
        body,
        stripeHeader(body, Math.floor(Date.now() / 1000) - 301),
        stripeBinding,
      ),
    ).toThrow("PAYMENT_SIGNATURE_INVALID");
    expect(() =>
      verifyAndNormalizeStripePayment(
        body + " ",
        stripeHeader(body),
        stripeBinding,
      ),
    ).toThrow("PAYMENT_SIGNATURE_INVALID");
  });

  it("rejects live mode and cross-account events even with valid signatures", () => {
    for (const event of [
      stripeEvent({ livemode: true }),
      stripeEvent({ account: "acct_other" }),
    ]) {
      const body = JSON.stringify(event);
      expect(() =>
        verifyAndNormalizeStripePayment(
          body,
          stripeHeader(body),
          stripeBinding,
        ),
      ).toThrow(/PAYMENT_(LIVE_MODE_DENIED|ACCOUNT_MISMATCH)/);
    }
    const body = JSON.stringify(stripeEvent({ account: "acct_owned" }));
    expect(
      verifyAndNormalizeStripePayment(body, stripeHeader(body), {
        ...stripeBinding,
        accountScope: "connected",
      })?.accountId,
    ).toBe("acct_owned");
  });

  it("retains the event identity across redelivery; never turns checkout approval into payment", () => {
    const body = JSON.stringify(stripeEvent());
    expect(
      verifyAndNormalizeStripePayment(body, stripeHeader(body), stripeBinding),
    ).toEqual(
      verifyAndNormalizeStripePayment(body, stripeHeader(body), stripeBinding),
    );
    const checkout = JSON.stringify(
      stripeEvent({ type: "checkout.session.completed" }),
    );
    expect(
      verifyAndNormalizeStripePayment(
        checkout,
        stripeHeader(checkout),
        stripeBinding,
      ),
    ).toBeNull();
  });

  it("rejects fractional minor units and oversized payloads", () => {
    const event = stripeEvent();
    event.data.object.amount_received = 1.5;
    const body = JSON.stringify(event);
    expect(() =>
      verifyAndNormalizeStripePayment(body, stripeHeader(body), stripeBinding),
    ).toThrow("PAYMENT_AMOUNT_INVALID");
    expect(() =>
      verifyAndNormalizeStripePayment(
        " ".repeat(MAX_PAYMENT_WEBHOOK_BYTES + 1),
        "bad",
        stripeBinding,
      ),
    ).toThrow("PAYMENT_PAYLOAD_TOO_LARGE");
  });
});

describe("FraudGuard PayPal observations", () => {
  it("uses the standard CRC32 check vector", () => {
    expect(paypalBodyCrc32("123456789")).toBe(0xcbf43926);
    expect(paypalBodyCrc32("")).toBe(0);
  });

  it("verifies RSA signatures and removes unrelated customer and tenant metadata", async () => {
    const body = JSON.stringify(paypalEvent());
    const loadCertificateKey = vi.fn(async () => keys.publicKey);
    const result = await verifyAndNormalizePayPalPayment(
      body,
      paypalHeaders(body),
      paypalBinding,
      { loadCertificateKey },
    );
    expect(result).toMatchObject({
      source: "paypal",
      environment: "sandbox",
      tenantId: "tenant_owned",
      organisationId: "org_owned",
      accountId: "MERCHANT12345",
      amountMinor: 1234,
      currency: "AUD",
    });
    expect(JSON.stringify(result)).not.toMatch(
      /attacker|private@|custom_id|invoice_id/,
    );
    expect(loadCertificateKey).toHaveBeenCalledWith(
      certUrl,
      expect.any(Number),
    );
  });

  it("rejects a changed raw body, another webhook ID and another merchant", async () => {
    const body = JSON.stringify(paypalEvent());
    const deps = { loadCertificateKey: async () => keys.publicKey };
    await expect(
      verifyAndNormalizePayPalPayment(
        body + " ",
        paypalHeaders(body),
        paypalBinding,
        deps,
      ),
    ).rejects.toThrow("PAYMENT_SIGNATURE_INVALID");
    await expect(
      verifyAndNormalizePayPalPayment(
        body,
        paypalHeaders(body),
        { ...paypalBinding, webhookId: "WH-OTHER" },
        deps,
      ),
    ).rejects.toThrow("PAYMENT_SIGNATURE_INVALID");
    await expect(
      verifyAndNormalizePayPalPayment(
        body,
        paypalHeaders(body),
        { ...paypalBinding, accountId: "OTHER12345" },
        deps,
      ),
    ).rejects.toThrow("PAYMENT_ACCOUNT_MISMATCH");
  });

  it("rejects expired and future transmissions before any certificate lookup", async () => {
    const body = JSON.stringify(paypalEvent());
    const loadCertificateKey = vi.fn(async () => keys.publicKey);
    for (const time of [Date.now() - 5 * 86_400_000, Date.now() + 600_000]) {
      await expect(
        verifyAndNormalizePayPalPayment(
          body,
          paypalHeaders(body, new Date(time).toISOString()),
          paypalBinding,
          { loadCertificateKey },
        ),
      ).rejects.toThrow("PAYMENT_SIGNATURE_EXPIRED");
    }
    expect(loadCertificateKey).not.toHaveBeenCalled();
  });

  it.each([
    "https://169.254.169.254/latest/meta-data",
    "https://api.paypal.com/v1/notifications/certs/CERT-live",
    "https://api.sandbox.paypal.com.attacker.invalid/v1/notifications/certs/CERT-test",
    "https://attacker@api.sandbox.paypal.com/v1/notifications/certs/CERT-test",
    "http://api.sandbox.paypal.com/v1/notifications/certs/CERT-test",
    "https://api.sandbox.paypal.com/v1/notifications/certs/CERT-test?redirect=other",
    "https://api.sandbox.paypal.com:8443/v1/notifications/certs/CERT-test",
    "https://api.sandbox.paypal.com/v1/oauth2/token",
  ])("rejects injected certificate URL %s without fetching", async (url) => {
    const body = JSON.stringify(paypalEvent());
    const headers = paypalHeaders(body);
    headers.set("paypal-cert-url", url);
    const loadCertificateKey = vi.fn(async () => keys.publicKey);
    await expect(
      verifyAndNormalizePayPalPayment(body, headers, paypalBinding, {
        loadCertificateKey,
      }),
    ).rejects.toThrow("PAYPAL_CERTIFICATE_URL_INVALID");
    expect(loadCertificateKey).not.toHaveBeenCalled();
  });

  it("restricts certificate transport, rejects HTML, and bounds streamed certificate data", async () => {
    expect(paypalSandboxCertificateUrl(certUrl)).toBe(certUrl);
    const fetchMock = vi.fn(
      async () =>
        new Response("<html>not a certificate</html>", {
          headers: { "content-type": "text/html" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadPayPalCertificateKey(certUrl)).rejects.toThrow(
      "PAYPAL_CERTIFICATE_INVALID",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      certUrl,
      expect.objectContaining({
        method: "GET",
        redirect: "error",
        cache: "no-store",
        signal: expect.any(AbortSignal),
      }),
    );
    fetchMock.mockResolvedValueOnce(
      new Response("x".repeat(16 * 1024 + 1), {
        headers: { "content-type": "text/plain" },
      }),
    );
    await expect(loadPayPalCertificateKey(certUrl)).rejects.toThrow(
      "PAYPAL_CERTIFICATE_INVALID",
    );
  });

  it("rejects simulator subscriptions and unsupported signing algorithms", async () => {
    const body = JSON.stringify(paypalEvent());
    const headers = paypalHeaders(body);
    const loadCertificateKey = vi.fn(async () => keys.publicKey);
    await expect(
      verifyAndNormalizePayPalPayment(
        body,
        headers,
        { ...paypalBinding, webhookId: "WEBHOOK_ID" },
        { loadCertificateKey },
      ),
    ).rejects.toThrow("PAYMENT_LIVE_MODE_DENIED");
    headers.set("paypal-auth-algo", "none");
    await expect(
      verifyAndNormalizePayPalPayment(body, headers, paypalBinding, {
        loadCertificateKey,
      }),
    ).rejects.toThrow("PAYMENT_SIGNATURE_INVALID");
    expect(loadCertificateKey).not.toHaveBeenCalled();
  });
});

describe("FraudGuard payment configuration and amounts", () => {
  const enabled = {
    MAPABLE_FRAUDGUARD_MODE: "advisory",
    MAPABLE_FRAUDGUARD_PAYMENT_OBSERVATION_ENABLED: "true",
    MAPABLE_FRAUDGUARD_PAYMENTS_ENVIRONMENT: "sandbox",
  };

  it("fails closed when disabled, misconfigured or set to live", () => {
    expect(() => stripeWebhookBinding({})).toThrow(
      "PAYMENT_OBSERVATION_DISABLED",
    );
    expect(() =>
      stripeWebhookBinding({ ...enabled, MAPABLE_FRAUDGUARD_MODE: "invalid" }),
    ).toThrow("PAYMENT_OBSERVATION_DISABLED");
    expect(() =>
      stripeWebhookBinding({
        ...enabled,
        MAPABLE_FRAUDGUARD_PAYMENTS_ENVIRONMENT: "live",
      }),
    ).toThrow("PAYMENT_SANDBOX_CONFIGURATION_REQUIRED");
    expect(() => stripeWebhookBinding(enabled)).toThrow(
      "PAYMENT_BINDING_CONFIGURATION_REQUIRED",
    );
    expect(() =>
      paypalWebhookBinding({
        ...enabled,
        MAPABLE_FRAUDGUARD_PAYPAL_WEBHOOK_ID: "WEBHOOK_ID",
        MAPABLE_FRAUDGUARD_PAYPAL_MERCHANT_ID: "MERCHANT12345",
      }),
    ).toThrow("PAYMENT_BINDING_CONFIGURATION_REQUIRED");
  });

  it("converts supported decimal currencies exactly and rejects silent rounding", () => {
    expect(decimalAmountMinor("0.10", "AUD")).toBe(10);
    expect(decimalAmountMinor("12.3", "AUD")).toBe(1230);
    expect(decimalAmountMinor("123", "JPY")).toBe(123);
    expect(() => decimalAmountMinor("0.001", "AUD")).toThrow(
      "PAYMENT_AMOUNT_PRECISION_INVALID",
    );
    expect(() => decimalAmountMinor("1.5", "JPY")).toThrow(
      "PAYMENT_AMOUNT_PRECISION_INVALID",
    );
    expect(() => decimalAmountMinor("1e2", "AUD")).toThrow(
      "PAYMENT_AMOUNT_INVALID",
    );
    expect(() => decimalAmountMinor("99999999999999999", "AUD")).toThrow(
      "PAYMENT_AMOUNT_INVALID",
    );
    expect(() => decimalAmountMinor("1", "XYZ")).toThrow(
      "PAYMENT_CURRENCY_UNSUPPORTED",
    );
  });
});
