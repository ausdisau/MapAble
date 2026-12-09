import { ingestPaymentObservation } from "@/lib/fraudguard/payment-ingestion";
import { stripeWebhookBinding } from "@/lib/fraudguard/payments/config";
import { verifyAndNormalizeStripePayment } from "@/lib/fraudguard/payments/stripe";
import {
  paymentWebhookFailure,
  readPaymentWebhookBody,
} from "@/lib/fraudguard/payments/validation";

export const runtime = "nodejs";
export const maxDuration = 15;

export async function POST(request: Request) {
  try {
    const binding = stripeWebhookBinding();
    const rawBody = await readPaymentWebhookBody(request);
    const observation = verifyAndNormalizeStripePayment(
      rawBody,
      request.headers.get("stripe-signature"),
      binding,
    );
    if (!observation) return Response.json({ received: true, ignored: true });
    // The durable receipt and outbox transaction must finish before acknowledging.
    await ingestPaymentObservation(observation);
    return Response.json({
      received: true,
      mode: "advisory",
      environment: "sandbox",
    });
  } catch (error) {
    return paymentWebhookFailure(error);
  }
}
