import {
  readFraudGuardJson,
  reviewInputSchema,
  withFraudGuardApi,
} from "@/lib/fraudguard/http";
import { reviewFraudGuardCase } from "@/lib/fraudguard/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ caseId: string }> },
) {
  return withFraudGuardApi(request, async (user) => ({
    case: await reviewFraudGuardCase(
      user,
      (await context.params).caseId,
      reviewInputSchema.parse(await readFraudGuardJson(request)),
    ),
  }));
}
