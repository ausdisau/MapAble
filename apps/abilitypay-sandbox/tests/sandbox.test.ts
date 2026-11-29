import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type Stripe from "stripe";
import { authenticate, databaseUrl, requireSandbox } from "../lib/config";
import { collectionPath, invoiceDigest, invoiceInput } from "../lib/domain";
import {
  createTestCheckout,
  createXeroDemoDraft,
  stripeSandbox,
  verifyStripeEvent,
} from "../lib/providers";

const input = {
  sourceRef: "demo-invoice",
  sourceVersion: 1,
  funding: "private_pay",
  amountCents: 12550,
  agreementRef: "demo-agreement",
  evidenceRef: "demo-service",
} as const;
const enabled = { ABILITYPAY_SANDBOX_ENABLED: "true" };
const stripeConfig = stripeSandbox({
  ABILITYPAY_STRIPE_TEST_KEY: "sk_test_fixture",
  ABILITYPAY_STRIPE_WEBHOOK_SECRET: "whsec_fixture",
});

test("invoice intake fixes funding, price and evidence to a synthetic snapshot", () => {
  assert.deepEqual(invoiceInput.parse(input), input);
  assert.equal(invoiceDigest(input), invoiceDigest({
    evidenceRef: input.evidenceRef,
    agreementRef: input.agreementRef,
    amountCents: input.amountCents,
    funding: input.funding,
    sourceVersion: input.sourceVersion,
    sourceRef: input.sourceRef,
  }));
  assert.notEqual(invoiceDigest(input), invoiceDigest({ ...input, sourceVersion: 2 }));
  assert.notEqual(invoiceDigest(input), invoiceDigest({ ...input, amountCents: 12551 }));
  for (const invalid of [
    { ...input, sourceRef: "record-1234" },
    { ...input, participantName: "Example" },
    { ...input, funding: "mixed" },
    { ...input, amountCents: 125.5 },
  ]) assert.equal(invoiceInput.safeParse(invalid).success, false);
  assert.equal(collectionPath("ndis_plan_managed"), "plan_manager_handoff");
  assert.equal(collectionPath("ndis_agency_managed"), "provider_claim_handoff");
  assert.equal(collectionPath("ndis_self_managed"), "checkout");
  assert.equal(collectionPath("private_pay"), "checkout");
});

test("sandbox and role credentials fail closed", () => {
  assert.doesNotThrow(() => requireSandbox(enabled));
  assert.doesNotThrow(() => requireSandbox({ ...enabled, VERCEL: "1", VERCEL_ENV: "preview" }));
  assert.throws(() => requireSandbox({}), /sandbox_disabled/);
  assert.throws(() => requireSandbox({ ...enabled, VERCEL: "1" }), /sandbox_disabled/);
  assert.throws(() => requireSandbox({ ...enabled, VERCEL_ENV: "production" }), /sandbox_disabled/);
  const auth = {
    ABILITYPAY_INTAKE_TOKEN: "intake".repeat(6),
    ABILITYPAY_REVIEW_TOKEN: "review".repeat(6),
    ABILITYPAY_FINANCE_TOKEN: "finance".repeat(6),
  };
  const request = new Request("http://127.0.0.1", {
    headers: { Authorization: "Bearer " + auth.ABILITYPAY_FINANCE_TOKEN },
  });
  assert.equal(authenticate(request, ["finance"], auth), "finance");
  assert.throws(() => authenticate(request, ["participant_review"], auth), /action_not_permitted/);
  assert.throws(() => authenticate(request, ["finance"], {
    ...auth,
    ABILITYPAY_INTAKE_TOKEN: auth.ABILITYPAY_FINANCE_TOKEN,
  }), /sandbox_auth_unavailable/);
  assert.throws(() => stripeSandbox({
    ABILITYPAY_STRIPE_TEST_KEY: "sk_live_fixture",
    ABILITYPAY_STRIPE_WEBHOOK_SECRET: "whsec_fixture",
  }), /stripe_sandbox_unavailable/);
  const host = "sandbox-pooler.neon.tech";
  const dedicated = {
    ABILITYPAY_DATABASE_HOST: host,
    ABILITYPAY_DATABASE_URL: "postgresql://abilitypay_runtime:fixture@" + host + "/abilitypay_sandbox?sslmode=disable",
  };
  assert.equal(new URL(databaseUrl(dedicated)).searchParams.get("sslmode"), "verify-full");
  assert.throws(() => databaseUrl({
    ...dedicated,
    ABILITYPAY_DATABASE_URL: dedicated.ABILITYPAY_DATABASE_URL.replace("abilitypay_runtime", "abilitypay_owner"),
  }), /sandbox_database_unavailable/);
});

test("Stripe Checkout uses the recorded AUD amount and requires a matching test response", async () => {
  const invoice = { id: randomUUID(), amountCents: 12550 };
  const response = {
    id: "cs_test_fixture",
    livemode: false,
    mode: "payment",
    client_reference_id: invoice.id,
    amount_total: invoice.amountCents,
    currency: "aud",
    url: "https://checkout.stripe.com/c/pay/cs_test_fixture",
  };
  const stripe = {
    checkout: { sessions: {
      create: async (params: Stripe.Checkout.SessionCreateParams, options: Stripe.RequestOptions) => {
        assert.equal(params.client_reference_id, invoice.id);
        assert.equal(params.line_items?.[0]?.price_data?.unit_amount, invoice.amountCents);
        assert.equal(params.line_items?.[0]?.price_data?.currency, "aud");
        assert.equal(options.idempotencyKey, "abilitypay-sandbox-checkout:" + invoice.id);
        return response;
      },
    } },
  } as unknown as Stripe;
  const origin = "http://127.0.0.1:3000";
  assert.equal((await createTestCheckout(stripe, invoice, origin)).externalId, "cs_test_fixture");
  response.url = "https://wrong.example/checkout";
  await assert.rejects(createTestCheckout(stripe, invoice, origin), /stripe_confirmation_mismatch/);
});

test("a signed Stripe test event distinguishes payment confirmation, pending and expiry", async () => {
  const id = randomUUID();
  const session = {
    id: "cs_test_fixture",
    object: "checkout.session",
    livemode: false,
    client_reference_id: id,
    mode: "payment",
    currency: "aud",
    amount_total: 12550,
    status: "complete",
    payment_status: "paid",
    metadata: { abilitypay_sandbox_invoice: id },
  };
  function eventPayload(type: string, status = "paid", livemode = false) {
    const payload = JSON.stringify({
      id: "evt_fixture", type, livemode,
      data: { object: { ...session, payment_status: status } },
    });
    const sig = stripeConfig.stripe.webhooks.generateTestHeaderString({
      payload,
      secret: stripeConfig.webhookSecret,
    });
    return { bytes: Buffer.from(payload), sig };
  }
  for (const [type, status, expected] of [
    ["checkout.session.completed", "paid", "test_payment_confirmed"],
    ["checkout.session.completed", "unpaid", "pending"],
    ["checkout.session.async_payment_succeeded", "paid", "test_payment_confirmed"],
    ["checkout.session.expired", "unpaid", "requires_review"],
  ]) {
    const { bytes, sig } = eventPayload(type, status);
    const result = await verifyStripeEvent(stripeConfig, bytes, sig);
    assert.equal(result?.invoiceId, id);
    assert.equal(result?.outcome, expected);
  }
  const { bytes, sig } = eventPayload("checkout.session.completed");
  await assert.rejects(verifyStripeEvent(stripeConfig, Buffer.concat([bytes, Buffer.from(" ")]), sig), /invalid_stripe_signature/);
  const live = eventPayload("checkout.session.completed", "paid", true);
  await assert.rejects(verifyStripeEvent(stripeConfig, live.bytes, live.sig), /stripe_live_event_rejected/);
});

test("Xero requires the configured Demo Company and verifies the draft receipt", async () => {
  const config = { token: "fixture".repeat(4), tenant: randomUUID(), contact: randomUUID(), account: "200" };
  const invoice = { id: randomUUID(), amountCents: 12550 };
  const invoiceId = randomUUID();
  let requests = 0;
  let demo = false;
  let status = "DRAFT";
  const fetchFixture: typeof fetch = async (request, options) => {
    requests++;
    assert.equal(new Headers(options?.headers).get("xero-tenant-id"), config.tenant);
    if (String(request).endsWith("/Organisation")) {
      return Response.json({ Organisations: [{ OrganisationID: config.tenant, IsDemoCompany: demo }] });
    }
    assert.equal(String(request), "https://api.xero.com/api.xro/2.0/Invoices");
    assert.equal(options?.method, "PUT");
    assert.equal(new Headers(options?.headers).get("idempotency-key"), "abilitypay-sandbox-xero:" + invoice.id);
    const [sent] = JSON.parse(String(options?.body)).Invoices;
    assert.equal(sent.Status, "DRAFT");
    assert.equal(sent.CurrencyCode, "AUD");
    assert.equal(sent.LineItems[0].UnitAmount, 125.5);
    return Response.json({ Invoices: [{
      InvoiceID: invoiceId,
      Type: "ACCREC",
      Status: status,
      CurrencyCode: "AUD",
      Total: 125.5,
      InvoiceNumber: sent.InvoiceNumber,
    }] });
  };
  await assert.rejects(createXeroDemoDraft(config, invoice, fetchFixture), /xero_demo_tenant_required/);
  assert.equal(requests, 1);
  demo = true;
  assert.deepEqual(await createXeroDemoDraft(config, invoice, fetchFixture), {
    externalId: invoiceId,
    receipt: { status: "demo_draft_confirmed", invoiceNumber: "MP-" + invoice.id },
  });
  status = "AUTHORISED";
  await assert.rejects(createXeroDemoDraft(config, invoice, fetchFixture), /xero_draft_unconfirmed/);
});
