import { z } from "zod";
import { authenticate, checkoutOrigin, requireSandbox } from "./config";
import { invoiceId, invoiceInput, reviewInput, SandboxError } from "./domain";
import {
  createTestCheckout,
  createXeroDemoDraft,
  stripeSandbox,
  verifyStripeEvent,
  xeroDemoConfiguration,
} from "./providers";
import { paymentStore, type ProviderReceipt } from "./store";

const maxJsonBytes = 16_384;
const maxWebhookBytes = 1_048_576;

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function bodyBytes(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel().catch(() => undefined);
        throw new SandboxError(413, "request_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

async function parseBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const bytes = await bodyBytes(request, maxJsonBytes);
  let data: unknown;
  try {
    data = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new SandboxError(400, "invalid_json");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new SandboxError(400, "invalid_synthetic_invoice_request");
  return parsed.data;
}

async function dispatch(id: string, kind: "checkout" | "xero") {
  const store = paymentStore();
  // Verify configuration before reserving the single outbound attempt.
  const provider = kind === "checkout"
    ? (() => {
      const { stripe } = stripeSandbox();
      const origin = checkoutOrigin();
      return (invoice: { id: string; amountCents: number }) => createTestCheckout(stripe, invoice, origin);
    })()
    : (() => {
      const config = xeroDemoConfiguration();
      return (invoice: { id: string; amountCents: number }) => createXeroDemoDraft(config, invoice);
    })();
  const invoice = await store.startOperation(id, kind);
  if (!invoice) {
    const detail = await store.detail(id, true);
    const existing = detail.operations.find((operation) => operation.kind === kind);
    if (existing?.state === "confirmed") return json(existing);
    if (existing?.state === "dispatching") return json(existing, 202);
    throw new SandboxError(409, "operation_requires_reconciliation");
  }

  let confirmation: ProviderReceipt;
  try {
    confirmation = await provider(invoice);
  } catch (error) {
    const code = error instanceof SandboxError ? error.code : "provider_response_unconfirmed";
    await store.finishOperation(id, kind, null, code);
    return json({ state: "requires_reconciliation", error: code }, 502);
  }
  return json(await store.finishOperation(id, kind, confirmation));
}

export async function sandboxRequest(request: Request, path: string[]) {
  try {
    requireSandbox();
    const [resource, item, action] = path;
    const method = request.method;
    if (method === "GET" && resource === "health" && path.length === 1) {
      return json(await paymentStore().health());
    }
    if (method === "POST" && resource === "stripe" && item === "webhook" && path.length === 2) {
      const config = stripeSandbox();
      const event = await verifyStripeEvent(
        config,
        await bodyBytes(request, maxWebhookBytes),
        request.headers.get("stripe-signature"),
      );
      return json(event ? await paymentStore().applyStripeReceipt(event) : { status: "ignored" });
    }
    if (resource !== "invoices") throw new SandboxError(404, "route_not_found");
    if (method === "POST" && path.length === 1) {
      authenticate(request, ["intake"]);
      const result = await paymentStore().create(await parseBody(request, invoiceInput));
      return json(result.invoice, result.created ? 201 : 200);
    }
    const id = invoiceId.safeParse(item);
    if (!id.success) throw new SandboxError(404, "route_not_found");
    if (method === "GET" && path.length === 2) {
      const role = authenticate(request, ["participant_review", "finance"]);
      return json(await paymentStore().detail(id.data, role === "finance"));
    }
    if (path.length !== 3) throw new SandboxError(404, "route_not_found");
    if (method === "GET" && action === "audit") {
      authenticate(request, ["participant_review", "finance"]);
      return json(await paymentStore().auditTrail(id.data));
    }
    if (method === "POST" && action === "review") {
      authenticate(request, ["participant_review"]);
      return json(await paymentStore().review(id.data, await parseBody(request, reviewInput)));
    }
    if (method === "POST" && action === "handoff") {
      authenticate(request, ["finance"]);
      return json(await paymentStore().handoff(id.data));
    }
    if (method === "POST" && (action === "checkout" || action === "xero")) {
      authenticate(request, ["finance"]);
      return await dispatch(id.data, action);
    }
    throw new SandboxError(404, "route_not_found");
  } catch (error) {
    if (error instanceof SandboxError) return json({ error: error.code }, error.status);
    // Driver/provider error objects can include credentials or request payloads.
    return json({ error: "sandbox_operation_unavailable" }, 503);
  }
}
