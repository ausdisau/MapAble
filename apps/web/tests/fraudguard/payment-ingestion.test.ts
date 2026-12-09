import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ transaction: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: mocks.transaction },
}));

import { ingestPaymentObservation } from "@/lib/fraudguard/payment-ingestion";
import type { NormalizedPaymentObservation } from "@/lib/fraudguard/payments/types";

type Row = Omit<
  NormalizedPaymentObservation,
  "amountMinor" | "currency" | "paymentStatus"
> & {
  id: string;
  amountMinor: number | null;
  currency: string | null;
  paymentStatus: string | null;
};
type OutboxRow = {
  id: string;
  tenantId: string;
  sourceEntityId: string;
  eventType: string;
  payloadJson: unknown;
};
let state: { observations: Row[]; outbox: OutboxRow[] };
let activeWorkspace: boolean;
let failOutbox: boolean;
let failObservation: boolean;
let serializationFailures: number;
const workspaceQueries: unknown[] = [];
const observation: NormalizedPaymentObservation = {
  tenantId: "tenant_bound",
  organisationId: "org_bound",
  source: "stripe",
  environment: "sandbox",
  accountId: "acct_bound",
  externalEventId: "evt_test",
  externalObjectId: "pi_test",
  eventType: "payment_intent.succeeded",
  occurredAt: new Date("2026-11-01T00:00:00.000Z"),
  amountMinor: 1250,
  currency: "AUD",
  paymentStatus: "succeeded",
  rawPayloadHash: "a".repeat(64),
  verification: "provider_signature",
};

/**
 * Transaction contract harness: draft writes become visible only on commit.
 * This exercises real ingestion, workspace validation, outbox and retry code.
 * It is not a substitute for the separate Postgres integration checks.
 */
beforeEach(() => {
  state = { observations: [], outbox: [] };
  activeWorkspace = true;
  failOutbox = false;
  failObservation = false;
  serializationFailures = 0;
  workspaceQueries.length = 0;
  vi.clearAllMocks();
  const env = {
    MAPABLE_FRAUDGUARD_MODE: "advisory",
    MAPABLE_FRAUDGUARD_PAYMENT_OBSERVATION_ENABLED: "true",
    MAPABLE_FRAUDGUARD_PAYMENTS_ENVIRONMENT: "sandbox",
    MAPABLE_FRAUDGUARD_STRIPE_TENANT_ID: "tenant_bound",
    MAPABLE_FRAUDGUARD_STRIPE_ORGANISATION_ID: "org_bound",
    MAPABLE_FRAUDGUARD_STRIPE_ACCOUNT_ID: "acct_bound",
    MAPABLE_FRAUDGUARD_STRIPE_ACCOUNT_SCOPE: "platform",
    MAPABLE_FRAUDGUARD_STRIPE_WEBHOOK_SECRET: "whsec_test_ingestion_only",
  };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  mocks.transaction.mockImplementation(
    async (work: (tx: unknown) => Promise<unknown>) => {
      const draft = structuredClone(state);
      const tx = {
        enterpriseProviderWorkspace: {
          findFirst: async (query: unknown) => {
            workspaceQueries.push(query);
            return activeWorkspace ? { organisationId: "org_bound" } : null;
          },
        },
        fraudGuardPaymentEvent: {
          findUnique: async ({
            where,
          }: {
            where: {
              source_environment_accountId_externalEventId: Record<
                string,
                string
              >;
            };
          }) => {
            const identity = where.source_environment_accountId_externalEventId;
            return (
              draft.observations.find(
                (row) =>
                  row.source === identity.source &&
                  row.environment === identity.environment &&
                  row.accountId === identity.accountId &&
                  row.externalEventId === identity.externalEventId,
              ) ?? null
            );
          },
          create: async ({ data }: { data: NormalizedPaymentObservation }) => {
            if (failObservation) throw new Error("database insert unavailable");
            const row: Row = {
              ...data,
              id: `observation-${draft.observations.length + 1}`,
              amountMinor: data.amountMinor ?? null,
              currency: data.currency ?? null,
              paymentStatus: data.paymentStatus ?? null,
            };
            draft.observations.push(row);
            return row;
          },
        },
        cloudEventOutbox: {
          create: async ({ data }: { data: OutboxRow }) => {
            if (failOutbox) throw new Error("outbox insert unavailable");
            draft.outbox.push(data);
            return data;
          },
        },
      };
      const result = await work(tx);
      if (serializationFailures > 0) {
        serializationFailures -= 1;
        throw Object.assign(new Error("retry transaction"), { code: "P2034" });
      }
      state = draft;
      return result;
    },
  );
});
afterEach(() => vi.unstubAllEnvs());

describe("FraudGuard durable payment ingestion", () => {
  it("commits the minimal observation and outbox in the same serializable transaction", async () => {
    await expect(ingestPaymentObservation(observation)).resolves.toEqual({
      duplicate: false,
    });
    expect(state.observations).toHaveLength(1);
    expect(state.outbox).toHaveLength(1);
    expect(state.outbox[0]).toMatchObject({
      tenantId: observation.tenantId,
      sourceEntityId: state.observations[0].id,
      eventType: "fraudguard.payment.observed",
      payloadJson: {
        observationId: state.observations[0].id,
        organisationId: observation.organisationId,
        source: "stripe",
        environment: "sandbox",
      },
    });
    expect(mocks.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ isolationLevel: "Serializable" }),
    );
    expect(workspaceQueries[0]).toEqual({
      where: {
        tenantId: "tenant_bound",
        organisationId: "org_bound",
        tenant: { status: "active" },
      },
      select: { organisationId: true },
    });
  });

  it("deduplicates repeat and reserialized deliveries while retaining first-delivery evidence", async () => {
    await ingestPaymentObservation(observation);
    await expect(ingestPaymentObservation({ ...observation })).resolves.toEqual(
      { duplicate: true },
    );
    await expect(
      ingestPaymentObservation({
        ...observation,
        rawPayloadHash: "b".repeat(64),
      }),
    ).resolves.toEqual({ duplicate: true });
    expect(state.observations).toHaveLength(1);
    expect(state.outbox).toHaveLength(1);
    expect(state.observations[0].rawPayloadHash).toBe("a".repeat(64));
  });

  it("compares canonical evidence instead of allowing a repeated ID to rewrite it", async () => {
    await ingestPaymentObservation(observation);
    const changes = [
      { externalObjectId: "pi_other" },
      { eventType: "payment_intent.payment_failed" },
      { occurredAt: new Date("2026-11-01T00:00:01.000Z") },
      { amountMinor: 1300 },
      { currency: "USD" },
      { paymentStatus: "failed" as const },
    ];
    for (const change of changes) {
      await expect(
        ingestPaymentObservation({ ...observation, ...change }),
      ).rejects.toMatchObject({ code: "EVENT_IDENTITY_CONFLICT", status: 409 });
    }
    expect(state.observations).toHaveLength(1);
    expect(state.outbox).toHaveLength(1);
    expect(state.observations[0].amountMinor).toBe(1250);
  });

  it("treats missing optional values and persisted nulls equivalently", async () => {
    const minimal = {
      ...observation,
      amountMinor: undefined,
      currency: undefined,
      paymentStatus: undefined,
    };
    await ingestPaymentObservation(minimal);
    await expect(
      ingestPaymentObservation({ ...minimal, rawPayloadHash: "b".repeat(64) }),
    ).resolves.toEqual({ duplicate: true });
    expect(state.observations).toHaveLength(1);
  });

  it("rejects an account or scope different from the trusted server binding before database work", async () => {
    for (const change of [
      { accountId: "acct_other" },
      { tenantId: "tenant_other" },
      { organisationId: "org_other" },
    ]) {
      await expect(
        ingestPaymentObservation({ ...observation, ...change }),
      ).rejects.toMatchObject({
        code: "PAYMENT_BINDING_MISMATCH",
        status: 403,
      });
    }
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(state.observations).toHaveLength(0);
  });

  it("cannot reassign an already received provider event by changing server tenant binding", async () => {
    await ingestPaymentObservation(observation);
    vi.stubEnv("MAPABLE_FRAUDGUARD_STRIPE_TENANT_ID", "tenant_other");
    vi.stubEnv("MAPABLE_FRAUDGUARD_STRIPE_ORGANISATION_ID", "org_other");
    await expect(
      ingestPaymentObservation({
        ...observation,
        tenantId: "tenant_other",
        organisationId: "org_other",
      }),
    ).rejects.toMatchObject({ code: "EVENT_IDENTITY_CONFLICT", status: 409 });
    expect(state.observations[0].tenantId).toBe("tenant_bound");
    expect(state.outbox).toHaveLength(1);
  });

  it("requires an active tenant/organisation workspace", async () => {
    activeWorkspace = false;
    await expect(ingestPaymentObservation(observation)).rejects.toMatchObject({
      status: 404,
    });
    expect(state).toEqual({ observations: [], outbox: [] });
  });

  it("rolls back an observation when its outbox write fails and permits a subsequent retry", async () => {
    failOutbox = true;
    await expect(ingestPaymentObservation(observation)).rejects.toThrow(
      "outbox insert unavailable",
    );
    expect(state).toEqual({ observations: [], outbox: [] });
    failOutbox = false;
    await expect(ingestPaymentObservation(observation)).resolves.toEqual({
      duplicate: false,
    });
    expect(state.observations).toHaveLength(1);
    expect(state.outbox).toHaveLength(1);
  });

  it("does not enqueue anything if the observation insert fails", async () => {
    failObservation = true;
    await expect(ingestPaymentObservation(observation)).rejects.toThrow(
      "database insert unavailable",
    );
    expect(state).toEqual({ observations: [], outbox: [] });
  });

  it("retries serialization failure without duplicate committed observations or outbox events", async () => {
    serializationFailures = 1;
    await expect(ingestPaymentObservation(observation)).resolves.toEqual({
      duplicate: false,
    });
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(state.observations).toHaveLength(1);
    expect(state.outbox).toHaveLength(1);
  });

  it("bounds serialization retries and leaves no partial commit on repeated failure", async () => {
    serializationFailures = 3;
    await expect(ingestPaymentObservation(observation)).rejects.toMatchObject({
      code: "P2034",
    });
    expect(mocks.transaction).toHaveBeenCalledTimes(3);
    expect(state).toEqual({ observations: [], outbox: [] });
  });

  it("fails closed before database work when the feature or payment gate is disabled", async () => {
    vi.stubEnv("MAPABLE_FRAUDGUARD_MODE", "off");
    await expect(ingestPaymentObservation(observation)).rejects.toMatchObject({
      code: "FRAUDGUARD_DISABLED",
    });
    vi.stubEnv("MAPABLE_FRAUDGUARD_MODE", "advisory");
    vi.stubEnv("MAPABLE_FRAUDGUARD_PAYMENT_OBSERVATION_ENABLED", "false");
    await expect(ingestPaymentObservation(observation)).rejects.toMatchObject({
      code: "PAYMENT_OBSERVATION_DISABLED",
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
