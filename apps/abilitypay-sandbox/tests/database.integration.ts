import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID, verify } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { databaseUrl } from "../lib/config";
import { canonicalJson, type Funding } from "../lib/domain";
import { sandboxRequest } from "../lib/http";
import { stripeSandbox } from "../lib/providers";
import { PaymentStore } from "../lib/store";

const key = generateKeyPairSync("ed25519").privateKey;
const tokens = {
  intake: randomBytes(36).toString("hex"),
  review: randomBytes(36).toString("hex"),
  finance: randomBytes(36).toString("hex"),
};
Object.assign(process.env, {
  ABILITYPAY_SANDBOX_ENABLED: "true",
  ABILITYPAY_INTAKE_TOKEN: tokens.intake,
  ABILITYPAY_REVIEW_TOKEN: tokens.review,
  ABILITYPAY_FINANCE_TOKEN: tokens.finance,
  ABILITYPAY_AUDIT_PRIVATE_KEY: key.export({ format: "der", type: "pkcs8" }).toString("base64"),
});
for (const name of [
  "ABILITYPAY_STRIPE_TEST_KEY", "ABILITYPAY_STRIPE_WEBHOOK_SECRET",
  "ABILITYPAY_XERO_DEMO_ACCESS_TOKEN",
]) delete process.env[name];

const pool = new Pool({ connectionString: databaseUrl(), max: 3, connectionTimeoutMillis: 6000 });
const store = new PaymentStore(pool, key);
after(() => pool.end());

const reference = () => "demo-" + randomUUID();
const snapshot = (funding: Funding) => ({
  sourceRef: reference(),
  sourceVersion: 1,
  funding,
  amountCents: 24670,
  agreementRef: reference(),
  evidenceRef: reference(),
});

async function request(path: string[], input: {
  role?: keyof typeof tokens;
  method?: string;
  body?: unknown;
} = {}) {
  const headers = new Headers();
  if (input.role) headers.set("authorization", "Bearer " + tokens[input.role]);
  const body = input.body === undefined ? undefined : JSON.stringify(input.body);
  if (body) headers.set("content-type", "application/json");
  const response = await sandboxRequest(new Request("http://127.0.0.1/api/" + path.join("/"), {
    method: input.method ?? "GET",
    body,
    headers,
  }), path);
  return { status: response.status, body: await response.json() };
}

test("dedicated database marker, runtime grants and API are ready", async () => {
  assert.deepEqual(await request(["health"]), {
    status: 200,
    body: { environment: "sandbox", database: "ready" },
  });
  const { rows } = await pool.query(
    "SELECT current_user AS role, has_table_privilege(current_user,'abilitypay.audit_event','UPDATE')"
    + " AS can_rewrite, has_table_privilege(current_user,'abilitypay.audit_event','DELETE') AS can_delete,"
    + " has_column_privilege(current_user,'abilitypay.invoice','amount_cents','UPDATE') AS can_change_price",
  );
  assert.deepEqual(rows[0], {
    role: "abilitypay_runtime", can_rewrite: false, can_delete: false, can_change_price: false,
  });
});

test("plan-managed handoff requires review of exact terms and preserves audit signatures", async () => {
  const source = snapshot("ndis_plan_managed");
  const intake = () => request(["invoices"], { role: "intake", method: "POST", body: source });
  const [first, second] = await Promise.all([intake(), intake()]);
  assert.deepEqual([first.status, second.status].sort(), [200, 201]);
  assert.deepEqual(first.body, second.body);
  const { id, invoiceDigest } = first.body;
  const command = (action: string, role: keyof typeof tokens, body?: unknown) =>
    request(["invoices", id, action], { role, body, method: "POST" });
  assert.equal((await request(["invoices"], {
    method: "POST", role: "intake", body: { ...source, sourceVersion: 2 },
  })).body.error, "invoice_source_conflict");
  assert.deepEqual(await command("handoff", "finance"), {
    status: 409, body: { error: "participant_approval_required" },
  });

  const review = { reviewRef: reference(), invoiceDigest, decision: "approve_for_processing" };
  assert.equal((await command("review", "finance", review)).status, 403);
  assert.equal((await command("review", "review", {
    ...review, invoiceDigest: "a".repeat(64),
  })).body.error, "invoice_version_changed");
  assert.equal((await command("review", "review", review)).body.review, "approved");
  assert.equal((await command("review", "review", review)).body.review, "approved");
  const exported = await command("handoff", "finance");
  assert.equal(exported.status, 200);
  assert.equal(exported.body.status, "export_prepared");
  assert.equal(exported.body.destination, "plan_manager_handoff");
  assert.equal(exported.body.reviewRef, review.reviewRef);
  assert.equal(exported.body.invoiceDigest, invoiceDigest);
  assert.deepEqual(await command("handoff", "finance"), exported);
  await assert.rejects(store.startOperation(id, "checkout"), /funding_requires_handoff/);
  assert.deepEqual(await command("xero", "finance"), {
    status: 503, body: { error: "xero_demo_unavailable" },
  });

  const dispute = await command("review", "review", {
    ...review, reviewRef: reference(), decision: "dispute",
  });
  assert.equal(dispute.body.review, "disputed");
  assert.equal((await command("handoff", "finance")).body.error, "participant_approval_required");
  const detail = await request(["invoices", id], { role: "finance" });
  assert.equal(detail.body.operations.length, 1);
  assert.equal(detail.body.invoice.review, "disputed");

  const { body: trail } = await request(["invoices", id, "audit"], { role: "review" });
  assert.equal(trail.algorithm, "Ed25519");
  assert.deepEqual(trail.events.map((event: { action: string }) => event.action), [
    "synthetic_invoice_recorded", "approve_for_processing", "handoff_prepared", "dispute",
  ]);
  let previous = null;
  for (const [index, row] of trail.events.entries()) {
    const { signature, ...event } = row;
    assert.equal(event.sequence, index + 1);
    assert.equal(event.previous_signature, previous);
    assert.equal(verify(null, Buffer.from(canonicalJson(event)), trail.signingPublicKey,
      Buffer.from(signature, "base64url")), true);
    previous = signature;
  }
});

test("agency-managed work prepares a provider claiming handoff", async () => {
  const { invoice } = await store.create(snapshot("ndis_agency_managed"));
  await store.review(invoice.id, {
    reviewRef: reference(), invoiceDigest: invoice.invoiceDigest, decision: "approve_for_processing",
  });
  const handoff = await request(["invoices", invoice.id, "handoff"], { role: "finance", method: "POST" });
  assert.equal(handoff.body.destination, "provider_claim_handoff");
  assert.equal(handoff.body.status, "export_prepared");
  await assert.rejects(store.startOperation(invoice.id, "checkout"), /funding_requires_handoff/);
});

test("a single checkout dispatch accepts a matched signed event once and preserves a dispute", async () => {
  const { invoice } = await store.create(snapshot("ndis_self_managed"));
  await store.review(invoice.id, {
    reviewRef: reference(), invoiceDigest: invoice.invoiceDigest, decision: "approve_for_processing",
  });
  const attempts = await Promise.all([
    store.startOperation(invoice.id, "checkout"),
    store.startOperation(invoice.id, "checkout"),
  ]);
  assert.equal(attempts.filter(Boolean).length, 1);
  const sessionId = "cs_test_" + randomUUID();
  const payment = {
    eventId: "evt_" + randomUUID(),
    invoiceId: invoice.id,
    sessionId,
    amountCents: invoice.amountCents,
    outcome: "test_payment_confirmed" as const,
  };
  await assert.rejects(store.applyStripeReceipt(payment), /stripe_session_receipt_pending/);
  await store.finishOperation(invoice.id, "checkout", {
    externalId: sessionId, receipt: { url: "https://checkout.stripe.com/c/pay/" + sessionId },
  });
  const path = ["invoices", invoice.id];
  assert.equal((await request(path, { role: "review" })).body.operations[0].receipt, null);
  assert.ok((await request(path, { role: "finance" })).body.operations[0].receipt.url);
  await assert.rejects(store.applyStripeReceipt({ ...payment, amountCents: 24671 }), /stripe_invoice_mismatch/);
  await assert.rejects(store.applyStripeReceipt({ ...payment, sessionId: "cs_test_wrong" }), /stripe_invoice_mismatch/);
  await store.review(invoice.id, {
    reviewRef: reference(), invoiceDigest: invoice.invoiceDigest, decision: "dispute",
  });
  assert.equal((await request(path, { role: "finance" })).body.operations[0].receipt, null);
  const payload = JSON.stringify({
    id: payment.eventId,
    type: "checkout.session.completed",
    livemode: false,
    data: { object: {
      id: sessionId, object: "checkout.session", mode: "payment", livemode: false,
      client_reference_id: invoice.id, metadata: { abilitypay_sandbox_invoice: invoice.id },
      currency: "aud", amount_total: invoice.amountCents, status: "complete", payment_status: "paid",
    } },
  });
  Object.assign(process.env, {
    ABILITYPAY_STRIPE_TEST_KEY: "sk_test_fixture",
    ABILITYPAY_STRIPE_WEBHOOK_SECRET: "whsec_fixture",
  });
  const config = stripeSandbox();
  function webhook() {
    const signature = config.stripe.webhooks.generateTestHeaderString({
      payload, secret: config.webhookSecret,
    });
    return sandboxRequest(new Request("http://127.0.0.1/api/stripe/webhook", {
      method: "POST", body: payload, headers: { "stripe-signature": signature },
    }), ["stripe", "webhook"]);
  }
  try {
    assert.deepEqual(await (await webhook()).json(), { status: "recorded" });
    assert.deepEqual(await (await webhook()).json(), { status: "duplicate" });
  } finally {
    delete process.env.ABILITYPAY_STRIPE_TEST_KEY;
    delete process.env.ABILITYPAY_STRIPE_WEBHOOK_SECRET;
  }
  await store.applyStripeReceipt({ ...payment, eventId: "evt_" + randomUUID(), outcome: "requires_review" });
  const final = (await request(path, { role: "review" })).body;
  assert.equal(final.invoice.review, "disputed");
  assert.equal(final.invoice.collection, "test_payment_confirmed");
  assert.equal(final.operations[0].receipt, null);
});

test("an unconfirmed dispatch requires reconciliation and cannot be sent twice", async () => {
  const { invoice } = await store.create(snapshot("private_pay"));
  await store.review(invoice.id, {
    reviewRef: reference(), invoiceDigest: invoice.invoiceDigest, decision: "approve_for_processing",
  });
  assert.ok(await store.startOperation(invoice.id, "xero"));
  const receipt = await store.finishOperation(invoice.id, "xero", null, "provider_response_unconfirmed");
  assert.equal(receipt.state, "requires_reconciliation");
  assert.equal(receipt.externalId, null);
  assert.equal(await store.startOperation(invoice.id, "xero"), null);
});
