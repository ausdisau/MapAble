import { createPublicKey, randomUUID, sign, type KeyObject } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { auditKey, databaseUrl } from "./config";
import {
  canonicalJson,
  collectionPath,
  invoiceDigest,
  SandboxError,
  type AuditActor,
  type Funding,
  type InvoiceInput,
  type OperationKind,
  type ReviewInput,
} from "./domain";

type Details = Record<string, string | number | null>;
type Review = "pending" | "approved" | "disputed";
type Collection = "pending" | "checkout_open" | "test_payment_confirmed" | "requires_review";
type OperationState = "dispatching" | "confirmed" | "requires_reconciliation";

type Invoice = {
  id: string;
  source_ref: string;
  source_version: number;
  funding: Funding;
  amount_cents: number;
  agreement_ref: string;
  evidence_ref: string;
  digest: string;
  review: Review;
  collection: Collection;
};

type Operation = {
  kind: OperationKind;
  state: OperationState;
  external_id: string | null;
  receipt: unknown;
};

export type ProviderReceipt = { externalId: string; receipt: Record<string, string> };
type StripeReceipt = {
  eventId: string;
  invoiceId: string;
  sessionId: string;
  amountCents: number;
  outcome: "pending" | "test_payment_confirmed" | "requires_review";
};

let pool: Pool | undefined;
export function paymentStore() {
  if (!pool) {
    pool = new Pool({
      connectionString: databaseUrl(),
      max: 2,
      connectionTimeoutMillis: 6_000,
      idleTimeoutMillis: 3_000,
    });
    pool.on("error", () => console.error("sandbox_idle_database_connection_error"));
  }
  return new PaymentStore(pool, auditKey());
}

async function requireSandboxDatabase(client: PoolClient) {
  const { rows } = await client.query<{ ok: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM abilitypay.environment WHERE marker = 'synthetic_sandbox_v1') AS ok",
  );
  if (!rows[0]?.ok) throw new SandboxError(503, "sandbox_database_unavailable");
}

async function lockInvoice(client: PoolClient, id: string): Promise<Invoice> {
  const { rows } = await client.query<Invoice>(
    "SELECT * FROM abilitypay.invoice WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (!rows[0]) throw new SandboxError(404, "invoice_not_found");
  return rows[0];
}

function visibleInvoice(invoice: Invoice) {
  return {
    id: invoice.id,
    sourceRef: invoice.source_ref,
    sourceVersion: invoice.source_version,
    funding: invoice.funding,
    amountCents: invoice.amount_cents,
    currency: "AUD",
    agreementRef: invoice.agreement_ref,
    evidenceRef: invoice.evidence_ref,
    invoiceDigest: invoice.digest,
    collectionPath: collectionPath(invoice.funding),
    review: invoice.review,
    collection: invoice.collection,
    environment: "sandbox",
  };
}

function requireApproval(invoice: Invoice) {
  if (invoice.review !== "approved") {
    throw new SandboxError(409, "participant_approval_required");
  }
}

function safeOperationReceipt(operation: Operation, revealCheckout: boolean) {
  if (operation.kind !== "checkout") {
    return {
      kind: operation.kind,
      state: operation.state,
      externalId: operation.external_id,
      receipt: operation.receipt,
    };
  }
  return {
    kind: operation.kind,
    state: operation.state,
    externalId: operation.external_id,
    receipt: revealCheckout ? operation.receipt : null,
  };
}

export class PaymentStore {
  constructor(
    private readonly pool: Pool,
    private readonly key: KeyObject,
  ) {}

  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL statement_timeout = '5s'");
      await client.query("SET LOCAL lock_timeout = '3s'");
      await requireSandboxDatabase(client);
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async audit(
    client: PoolClient,
    invoiceId: string,
    actor: AuditActor,
    action: string,
    details: Details,
  ) {
    const { rows } = await client.query<{ sequence: number; signature: string }>(
      "SELECT sequence, signature FROM abilitypay.audit_event WHERE invoice_id = $1 ORDER BY sequence DESC LIMIT 1",
      [invoiceId],
    );
    const event = {
      invoice_id: invoiceId,
      sequence: (rows[0]?.sequence ?? 0) + 1,
      actor,
      action,
      details,
      event_time: new Date().toISOString(),
      previous_signature: rows[0]?.signature ?? null,
    };
    const signature = sign(null, Buffer.from(canonicalJson(event)), this.key).toString("base64url");
    await client.query(
      "INSERT INTO abilitypay.audit_event"
      + " (invoice_id, sequence, actor, action, details, event_time, previous_signature, signature)"
      + " VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [invoiceId, event.sequence, actor, action, details, event.event_time, event.previous_signature, signature],
    );
  }

  health() {
    return this.transaction(() => Promise.resolve({ environment: "sandbox", database: "ready" }));
  }

  create(input: InvoiceInput) {
    return this.transaction(async (client) => {
      const digest = invoiceDigest(input);
      const result = await client.query<Invoice>(
        "INSERT INTO abilitypay.invoice"
        + " (id,source_ref,source_version,funding,amount_cents,agreement_ref,evidence_ref,digest)"
        + " VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (source_ref) DO NOTHING RETURNING *",
        [randomUUID(), input.sourceRef, input.sourceVersion, input.funding, input.amountCents,
          input.agreementRef, input.evidenceRef, digest],
      );
      if (result.rows[0]) {
        await this.audit(client, result.rows[0].id, "intake", "synthetic_invoice_recorded", { digest });
        return { created: true, invoice: visibleInvoice(result.rows[0]) };
      }
      const prior = await client.query<Invoice>(
        "SELECT * FROM abilitypay.invoice WHERE source_ref = $1",
        [input.sourceRef],
      );
      if (prior.rows[0]?.digest !== digest) throw new SandboxError(409, "invoice_source_conflict");
      return { created: false, invoice: visibleInvoice(prior.rows[0]) };
    });
  }

  review(id: string, input: ReviewInput) {
    return this.transaction(async (client) => {
      const invoice = await lockInvoice(client, id);
      if (invoice.digest !== input.invoiceDigest) {
        throw new SandboxError(409, "invoice_version_changed");
      }
      const prior = await client.query<{ invoice_id: string; invoice_digest: string; decision: string }>(
        "SELECT invoice_id, invoice_digest, decision FROM abilitypay.review_receipt WHERE ref = $1",
        [input.reviewRef],
      );
      const recorded = prior.rows[0];
      if (recorded) {
        if (recorded.invoice_id !== id || recorded.invoice_digest !== invoice.digest ||
          recorded.decision !== input.decision) {
          throw new SandboxError(409, "review_reference_conflict");
        }
        return visibleInvoice(invoice);
      }
      if (input.decision === "approve_for_processing" && invoice.review !== "pending") {
        throw new SandboxError(409, "review_state_conflict");
      }
      const saved = await client.query(
        "INSERT INTO abilitypay.review_receipt (ref,invoice_id,invoice_digest,decision)"
        + " VALUES ($1,$2,$3,$4) ON CONFLICT (ref) DO NOTHING",
        [input.reviewRef, id, invoice.digest, input.decision],
      );
      if (!saved.rowCount) throw new SandboxError(409, "review_reference_conflict");
      invoice.review = input.decision === "dispute" ? "disputed" : "approved";
      await client.query("UPDATE abilitypay.invoice SET review = $2 WHERE id = $1", [id, invoice.review]);
      await this.audit(client, id, "participant_review", input.decision, {
        invoiceDigest: invoice.digest,
        reviewRef: input.reviewRef,
      });
      return visibleInvoice(invoice);
    });
  }

  detail(id: string, finance: boolean) {
    return this.transaction(async (client) => {
      const invoice = await lockInvoice(client, id);
      const { rows } = await client.query<Operation>(
        "SELECT kind, CASE WHEN state = 'dispatching' AND started_at < now() - interval '1 minute'"
        + " THEN 'requires_reconciliation' ELSE state END AS state, external_id, receipt"
        + " FROM abilitypay.operation WHERE invoice_id = $1 ORDER BY kind",
        [id],
      );
      return {
        invoice: visibleInvoice(invoice),
        operations: rows.map((operation) => safeOperationReceipt(
          operation,
          finance && invoice.review === "approved" && invoice.collection === "checkout_open",
        )),
      };
    });
  }

  auditTrail(id: string) {
    return this.transaction(async (client) => {
      await lockInvoice(client, id);
      const { rows } = await client.query(
        "SELECT * FROM abilitypay.audit_event WHERE invoice_id = $1 ORDER BY sequence",
        [id],
      );
      return {
        signingPublicKey: createPublicKey(this.key).export({ type: "spki", format: "pem" }),
        algorithm: "Ed25519",
        events: rows,
      };
    });
  }

  handoff(id: string) {
    return this.transaction(async (client) => {
      const invoice = await lockInvoice(client, id);
      requireApproval(invoice);
      const destination = collectionPath(invoice.funding);
      if (destination === "checkout") throw new SandboxError(409, "funding_handoff_not_available");
      const prior = await client.query<{ receipt: unknown }>(
        "SELECT receipt FROM abilitypay.operation WHERE invoice_id = $1 AND kind = 'handoff'",
        [id],
      );
      if (prior.rows[0]) return prior.rows[0].receipt;
      const approval = await client.query<{ ref: string }>(
        "SELECT ref FROM abilitypay.review_receipt WHERE invoice_id = $1"
        + " AND invoice_digest = $2 AND decision = 'approve_for_processing'",
        [id, invoice.digest],
      );
      if (!approval.rows[0]) throw new SandboxError(409, "approval_receipt_missing");
      const receipt = {
        ...visibleInvoice(invoice),
        reviewRef: approval.rows[0].ref,
        destination,
        status: "export_prepared",
      };
      await client.query(
        "INSERT INTO abilitypay.operation (invoice_id,kind,state,receipt) VALUES ($1,'handoff','confirmed',$2)",
        [id, receipt],
      );
      await this.audit(client, id, "finance", "handoff_prepared", { destination });
      return receipt;
    });
  }

  startOperation(id: string, kind: "checkout" | "xero") {
    return this.transaction(async (client) => {
      const invoice = await lockInvoice(client, id);
      requireApproval(invoice);
      if (kind === "checkout" && collectionPath(invoice.funding) !== "checkout") {
        throw new SandboxError(409, "funding_requires_handoff");
      }
      const started = await client.query(
        "INSERT INTO abilitypay.operation (invoice_id,kind,state) VALUES ($1,$2,'dispatching')"
        + " ON CONFLICT (invoice_id,kind) DO NOTHING",
        [id, kind],
      );
      if (!started.rowCount) return null;
      await this.audit(client, id, "finance", "provider_dispatch_started", { kind });
      return { id, amountCents: invoice.amount_cents };
    });
  }

  finishOperation(id: string, kind: "checkout" | "xero", result: ProviderReceipt | null, errorCode?: string) {
    return this.transaction(async (client) => {
      const invoice = await lockInvoice(client, id);
      const state: OperationState = result ? "confirmed" : "requires_reconciliation";
      const receipt = await client.query<Operation>(
        "UPDATE abilitypay.operation SET state = $3, external_id = $4, receipt = $5"
        + " WHERE invoice_id = $1 AND kind = $2 AND state = 'dispatching' RETURNING *",
        [id, kind, state, result?.externalId ?? null, result?.receipt ?? null],
      );
      if (!receipt.rows[0]) throw new SandboxError(409, "operation_state_conflict");
      if (kind === "checkout" && result) {
        await client.query("UPDATE abilitypay.invoice SET collection = 'checkout_open' WHERE id = $1", [id]);
      }
      await this.audit(client, id, "finance", state === "confirmed" ? "provider_confirmed" : "provider_review_required", {
        kind,
        externalId: result?.externalId ?? null,
        errorCode: errorCode ?? null,
      });
      return safeOperationReceipt(receipt.rows[0], invoice.review === "approved");
    });
  }

  applyStripeReceipt(event: StripeReceipt) {
    return this.transaction(async (client) => {
      const invoice = await lockInvoice(client, event.invoiceId);
      if (collectionPath(invoice.funding) !== "checkout" || event.amountCents !== invoice.amount_cents) {
        throw new SandboxError(400, "stripe_invoice_mismatch");
      }
      const operation = await client.query<Operation>(
        "SELECT kind,state,external_id,receipt FROM abilitypay.operation"
        + " WHERE invoice_id = $1 AND kind = 'checkout'",
        [invoice.id],
      );
      if (operation.rows[0]?.state !== "confirmed") {
        throw new SandboxError(503, "stripe_session_receipt_pending");
      }
      if (operation.rows[0].external_id !== event.sessionId) {
        throw new SandboxError(400, "stripe_invoice_mismatch");
      }
      const inserted = await client.query(
        "INSERT INTO abilitypay.stripe_event (event_id,invoice_id) VALUES ($1,$2)"
        + " ON CONFLICT (event_id) DO NOTHING",
        [event.eventId, invoice.id],
      );
      if (!inserted.rowCount) return { status: "duplicate" };

      if (event.outcome !== "pending" && invoice.collection !== "test_payment_confirmed") {
        await client.query("UPDATE abilitypay.invoice SET collection = $2 WHERE id = $1", [
          invoice.id, event.outcome,
        ]);
      }
      await this.audit(client, invoice.id, "stripe_test_webhook", "stripe_event_recorded", {
        eventId: event.eventId,
        sessionId: event.sessionId,
        reportedState: event.outcome,
        participantReview: invoice.review,
      });
      return { status: "recorded" };
    });
  }
}
