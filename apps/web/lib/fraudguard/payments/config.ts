import type { PayPalWebhookBinding, StripeWebhookBinding } from "./types";
import { identifier, PaymentWebhookError } from "./validation";

type PaymentEnvironment = Record<string, string | undefined>;

export function assertPaymentObservationEnabled(
  env: PaymentEnvironment = process.env,
): void {
  if (
    env.MAPABLE_FRAUDGUARD_MODE !== "advisory" ||
    env.MAPABLE_FRAUDGUARD_PAYMENT_OBSERVATION_ENABLED !== "true"
  ) {
    throw new PaymentWebhookError("PAYMENT_OBSERVATION_DISABLED", 404);
  }
  if (env.MAPABLE_FRAUDGUARD_PAYMENTS_ENVIRONMENT !== "sandbox") {
    throw new PaymentWebhookError(
      "PAYMENT_SANDBOX_CONFIGURATION_REQUIRED",
      503,
    );
  }
}

function configuredIdentifier(env: PaymentEnvironment, key: string): string {
  try {
    return identifier(env[key]);
  } catch {
    throw new PaymentWebhookError(
      "PAYMENT_BINDING_CONFIGURATION_REQUIRED",
      503,
    );
  }
}

export function stripeWebhookBinding(
  env: PaymentEnvironment = process.env,
): StripeWebhookBinding {
  assertPaymentObservationEnabled(env);
  const accountId = configuredIdentifier(
    env,
    "MAPABLE_FRAUDGUARD_STRIPE_ACCOUNT_ID",
  );
  const webhookSecret = env.MAPABLE_FRAUDGUARD_STRIPE_WEBHOOK_SECRET;
  const accountScope = env.MAPABLE_FRAUDGUARD_STRIPE_ACCOUNT_SCOPE;
  if (
    !/^acct_[A-Za-z0-9]+$/.test(accountId) ||
    !webhookSecret?.startsWith("whsec_") ||
    webhookSecret.length < 16 ||
    (accountScope !== "platform" && accountScope !== "connected")
  ) {
    throw new PaymentWebhookError(
      "PAYMENT_BINDING_CONFIGURATION_REQUIRED",
      503,
    );
  }
  return {
    tenantId: configuredIdentifier(env, "MAPABLE_FRAUDGUARD_STRIPE_TENANT_ID"),
    organisationId: configuredIdentifier(
      env,
      "MAPABLE_FRAUDGUARD_STRIPE_ORGANISATION_ID",
    ),
    accountId,
    environment: "sandbox",
    accountScope,
    webhookSecret,
  };
}

export function paypalWebhookBinding(
  env: PaymentEnvironment = process.env,
): PayPalWebhookBinding {
  assertPaymentObservationEnabled(env);
  const webhookId = configuredIdentifier(
    env,
    "MAPABLE_FRAUDGUARD_PAYPAL_WEBHOOK_ID",
  );
  const accountId = configuredIdentifier(
    env,
    "MAPABLE_FRAUDGUARD_PAYPAL_MERCHANT_ID",
  );
  // The public simulator ID is not an authenticated, merchant-bound subscription.
  if (webhookId === "WEBHOOK_ID" || !/^[A-Z0-9]{5,32}$/.test(accountId)) {
    throw new PaymentWebhookError(
      "PAYMENT_BINDING_CONFIGURATION_REQUIRED",
      503,
    );
  }
  return {
    tenantId: configuredIdentifier(env, "MAPABLE_FRAUDGUARD_PAYPAL_TENANT_ID"),
    organisationId: configuredIdentifier(
      env,
      "MAPABLE_FRAUDGUARD_PAYPAL_ORGANISATION_ID",
    ),
    accountId,
    environment: "sandbox",
    webhookId,
  };
}
