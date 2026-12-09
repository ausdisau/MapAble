import { randomUUID } from "node:crypto";

import { appendCloudEvent } from "@/lib/platform/event-outbox-service";

import { assertActiveWorkspace } from "./access";
import { assertFraudGuardEnabled, FraudGuardError } from "./config";
import { paypalWebhookBinding, stripeWebhookBinding } from "./payments/config";
import type { NormalizedPaymentObservation } from "./payments/types";
import { fraudGuardTransaction } from "./transaction";

interface PersistedPaymentEvidence {
  tenantId: string;
  organisationId: string;
  externalObjectId: string;
  eventType: string;
  occurredAt: Date;
  amountMinor: number | null;
  currency: string | null;
  paymentStatus: string | null;
}

function samePaymentEvidence(
  existing: PersistedPaymentEvidence,
  input: NormalizedPaymentObservation,
): boolean {
  // The raw hash is evidence of the first delivery, not a deduplication key.
  // Reserialization or provider delivery bookkeeping can change the raw body.
  return (
    existing.tenantId === input.tenantId &&
    existing.organisationId === input.organisationId &&
    existing.externalObjectId === input.externalObjectId &&
    existing.eventType === input.eventType &&
    existing.occurredAt.getTime() === input.occurredAt.getTime() &&
    existing.amountMinor === (input.amountMinor ?? null) &&
    existing.currency === (input.currency ?? null) &&
    existing.paymentStatus === (input.paymentStatus ?? null)
  );
}

/** Called only after provider signature verification. No financial commands are imported here. */
export async function ingestPaymentObservation(
  input: NormalizedPaymentObservation,
): Promise<{ duplicate: boolean }> {
  assertFraudGuardEnabled();
  if (
    process.env.MAPABLE_FRAUDGUARD_PAYMENT_OBSERVATION_ENABLED !== "true" ||
    input.environment !== "sandbox" ||
    input.verification !== "provider_signature"
  )
    throw new FraudGuardError(
      "PAYMENT_OBSERVATION_DISABLED",
      503,
      "Sandbox payment observation is not enabled.",
    );
  const binding =
    input.source === "stripe"
      ? stripeWebhookBinding()
      : input.source === "paypal"
        ? paypalWebhookBinding()
        : null;
  if (
    !binding ||
    binding.tenantId !== input.tenantId ||
    binding.organisationId !== input.organisationId ||
    binding.accountId !== input.accountId
  ) {
    throw new FraudGuardError(
      "PAYMENT_BINDING_MISMATCH",
      403,
      "The payment observation does not match its configured workspace.",
    );
  }
  return fraudGuardTransaction(async (db) => {
    await assertActiveWorkspace(db, {
      tenantId: input.tenantId,
      organisationId: input.organisationId,
    });
    const identity = {
      source: input.source,
      environment: input.environment,
      accountId: input.accountId,
      externalEventId: input.externalEventId,
    };
    const existing = await db.fraudGuardPaymentEvent.findUnique({
      where: { source_environment_accountId_externalEventId: identity },
    });
    if (existing) {
      if (!samePaymentEvidence(existing, input))
        throw new FraudGuardError(
          "EVENT_IDENTITY_CONFLICT",
          409,
          "The payment event conflicts with an existing observation.",
        );
      return { duplicate: true };
    }
    const event = await db.fraudGuardPaymentEvent.create({
      data: {
        ...identity,
        tenantId: input.tenantId,
        organisationId: input.organisationId,
        externalObjectId: input.externalObjectId,
        eventType: input.eventType,
        occurredAt: input.occurredAt,
        amountMinor: input.amountMinor,
        currency: input.currency,
        paymentStatus: input.paymentStatus,
        rawPayloadHash: input.rawPayloadHash,
        verification: input.verification,
      },
    });
    const id = randomUUID();
    await appendCloudEvent(db, {
      id,
      type: "fraudguard.payment.observed",
      version: 1,
      occurredAt: new Date().toISOString(),
      tenantId: input.tenantId,
      sourceModule: "fraudguard",
      sourceEntityId: event.id,
      correlationId: id,
      traceId: id,
      topic: "fraudguard.review",
      payload: {
        observationId: event.id,
        organisationId: input.organisationId,
        source: input.source,
        environment: "sandbox",
      },
    });
    return { duplicate: false };
  });
}
