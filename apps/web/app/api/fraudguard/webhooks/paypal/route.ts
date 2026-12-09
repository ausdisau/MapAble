import { ingestPaymentObservation } from "@/lib/fraudguard/payment-ingestion";
import { paypalWebhookBinding } from "@/lib/fraudguard/payments/config";
import { verifyAndNormalizePayPalPayment } from "@/lib/fraudguard/payments/paypal";
import {
  paymentWebhookFailure,
  readPaymentWebhookBody,
} from "@/lib/fraudguard/payments/validation";

export const runtime = "nodejs";
export const maxDuration = 15;

export async function POST(request: Request) {
  try {
    const binding = paypalWebhookBinding();
    const rawBody = await readPaymentWebhookBody(request);
    const observation = await verifyAndNormalizePayPalPayment(
      rawBody,
      request.headers,
      binding,
    );
    if (!observation) return Response.json({ received: true, ignored: true });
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
