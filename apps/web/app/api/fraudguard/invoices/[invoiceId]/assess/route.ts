import { z } from "zod";

import { readFraudGuardJson, withFraudGuardApi } from "@/lib/fraudguard/http";
import { assessBillingInvoice } from "@/lib/fraudguard/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ invoiceId: string }> },
) {
  return withFraudGuardApi(request, async (user) => {
    z.object({})
      .strict()
      .parse(await readFraudGuardJson(request));
    return {
      case: await assessBillingInvoice(user, (await context.params).invoiceId),
    };
  });
}
