import { withFraudGuardApi } from "@/lib/fraudguard/http";
import { getFraudGuardCase } from "@/lib/fraudguard/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ caseId: string }> },
) {
  return withFraudGuardApi(request, async (user) => ({
    case: await getFraudGuardCase(user, (await context.params).caseId),
  }));
}
