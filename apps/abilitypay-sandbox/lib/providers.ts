import Stripe from "stripe";
import { z } from "zod";
import { checkoutOrigin, type SandboxEnvironment } from "./config";
import { SandboxError } from "./domain";

const stripeVersion = "2026-11-18.endive";
export type ProviderInvoice = { id: string; amountCents: number };

export function stripeSandbox(env: SandboxEnvironment = process.env) {
  const key = env.ABILITYPAY_STRIPE_TEST_KEY;
  const webhookSecret = env.ABILITYPAY_STRIPE_WEBHOOK_SECRET;
  if (!key || !/^(?:rk|sk)_test_[A-Za-z0-9]+$/.test(key) || !webhookSecret?.startsWith("whsec_")) {
    throw new SandboxError(503, "stripe_sandbox_unavailable");
  }
  return {
    stripe: new Stripe(key, {
      apiVersion: stripeVersion,
      maxNetworkRetries: 0,
      timeout: 7_000,
    }),
    webhookSecret,
  };
}

export async function createTestCheckout(
  stripe: Stripe,
  invoice: ProviderInvoice,
  origin = checkoutOrigin(),
) {
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      success_url: origin + "/?checkout=return",
      cancel_url: origin + "/?checkout=cancelled",
      client_reference_id: invoice.id,
      integration_identifier: "mapable-pay-sandbox-qtrhvmwk",
      metadata: { abilitypay_sandbox_invoice: invoice.id },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "aud",
            unit_amount: invoice.amountCents,
            product_data: { name: "MapAble Pay synthetic invoice" },
          },
        },
      ],
    },
    { idempotencyKey: "abilitypay-sandbox-checkout:" + invoice.id },
  );

  const url = session.url ? new URL(session.url) : null;
  if (
    session.livemode !== false ||
    session.mode !== "payment" ||
    session.client_reference_id !== invoice.id ||
    session.amount_total !== invoice.amountCents ||
    session.currency !== "aud" ||
    !session.id.startsWith("cs_test_") ||
    url?.protocol !== "https:" ||
    url.hostname !== "checkout.stripe.com"
  ) {
    throw new SandboxError(502, "stripe_confirmation_mismatch");
  }
  return { externalId: session.id, receipt: { url: url.toString() } };
}

const handledStripeEvents = new Set<string>([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
]);

export async function verifyStripeEvent(
  config: ReturnType<typeof stripeSandbox>,
  payload: Buffer,
  signature: string | null,
) {
  if (!signature) throw new SandboxError(400, "invalid_stripe_signature");
  let event: Stripe.Event;
  try {
    event = await config.stripe.webhooks.constructEventAsync(
      payload,
      signature,
      config.webhookSecret,
    );
  } catch {
    throw new SandboxError(400, "invalid_stripe_signature");
  }
  if (event.livemode !== false) throw new SandboxError(400, "stripe_live_event_rejected");
  if (!handledStripeEvents.has(event.type)) return null;
  const session = event.data.object as Stripe.Checkout.Session;
  const invoiceId = session.metadata?.abilitypay_sandbox_invoice;
  if (!invoiceId) return null;
  if (
    !z.uuid().safeParse(invoiceId).success ||
    session.object !== "checkout.session" ||
    session.livemode !== false ||
    session.client_reference_id !== invoiceId ||
    session.mode !== "payment" ||
    !session.id.startsWith("cs_test_") ||
    session.currency !== "aud" ||
    !Number.isInteger(session.amount_total) ||
    !event.id.startsWith("evt_")
  ) {
    throw new SandboxError(400, "stripe_event_mismatch");
  }

  let outcome: "test_payment_confirmed" | "requires_review" | "pending" = "pending";
  if (
    (event.type === "checkout.session.completed" ||
      event.type === "checkout.session.async_payment_succeeded") &&
    session.status === "complete" &&
    session.payment_status === "paid"
  ) {
    outcome = "test_payment_confirmed";
  } else if (
    event.type === "checkout.session.expired" ||
    event.type === "checkout.session.async_payment_failed"
  ) {
    outcome = "requires_review";
  }
  return {
    eventId: event.id,
    invoiceId,
    sessionId: session.id,
    amountCents: session.amount_total!,
    outcome,
  };
}

const demoConfig = z.object({
  token: z.string().min(20),
  tenant: z.uuid(),
  contact: z.uuid(),
  account: z.string().regex(/^[A-Za-z0-9-]{1,16}$/),
});

export function xeroDemoConfiguration(env: SandboxEnvironment = process.env) {
  const config = demoConfig.safeParse({
    token: env.ABILITYPAY_XERO_DEMO_ACCESS_TOKEN,
    tenant: env.ABILITYPAY_XERO_DEMO_TENANT_ID,
    contact: env.ABILITYPAY_XERO_DEMO_CONTACT_ID,
    account: env.ABILITYPAY_XERO_DEMO_ACCOUNT_CODE,
  });
  if (!config.success) throw new SandboxError(503, "xero_demo_unavailable");
  return config.data;
}

const organisationResponse = z.object({
  Organisations: z.tuple([
    z.object({ OrganisationID: z.uuid(), IsDemoCompany: z.literal(true) }),
  ]),
});
const invoiceResponse = z.object({
  Invoices: z.tuple([z.object({
    InvoiceID: z.uuid(),
    InvoiceNumber: z.string(),
    Status: z.literal("DRAFT"),
    Type: z.literal("ACCREC"),
    CurrencyCode: z.literal("AUD"),
    Total: z.number(),
    HasErrors: z.literal(false).optional(),
  })]),
});

export async function createXeroDemoDraft(
  config: ReturnType<typeof xeroDemoConfiguration>,
  invoice: ProviderInvoice,
  request: typeof fetch = fetch,
) {
  const api = "https://api.xero.com/api.xro/2.0/";
  const headers = {
    Authorization: "Bearer " + config.token,
    "xero-tenant-id": config.tenant,
    Accept: "application/json",
  };
  const lookup = await request(api + "Organisation", {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  });
  if (!lookup.ok) throw new SandboxError(502, "xero_demo_verification_failed");
  const organisation = organisationResponse.safeParse(await lookup.json());
  if (
    !organisation.success ||
    organisation.data.Organisations[0].OrganisationID.toLowerCase() !== config.tenant.toLowerCase()
  ) {
    throw new SandboxError(422, "xero_demo_tenant_required");
  }

  const invoiceNumber = "MP-" + invoice.id;
  const response = await request(api + "Invoices", {
    method: "PUT",
    headers: {
      ...headers,
      "Content-Type": "application/json",
      "Idempotency-Key": "abilitypay-sandbox-xero:" + invoice.id,
    },
    redirect: "error",
    signal: AbortSignal.timeout(7_000),
    body: JSON.stringify({
      Invoices: [{
        Type: "ACCREC",
        Status: "DRAFT",
        Contact: { ContactID: config.contact },
        CurrencyCode: "AUD",
        InvoiceNumber: invoiceNumber,
        LineAmountTypes: "NoTax",
        LineItems: [{
          Description: "MapAble Pay synthetic invoice",
          Quantity: 1,
          UnitAmount: invoice.amountCents / 100,
          AccountCode: config.account,
        }],
      }],
    }),
  });
  if (!response.ok) throw new SandboxError(502, "xero_draft_unconfirmed");
  const parsed = invoiceResponse.safeParse(await response.json());
  const record = parsed.success ? parsed.data.Invoices[0] : null;
  if (!record || record.InvoiceNumber !== invoiceNumber || Math.round(record.Total * 100) !== invoice.amountCents) {
    throw new SandboxError(502, "xero_draft_unconfirmed");
  }
  return {
    externalId: record.InvoiceID,
    receipt: { status: "demo_draft_confirmed", invoiceNumber },
  };
}
