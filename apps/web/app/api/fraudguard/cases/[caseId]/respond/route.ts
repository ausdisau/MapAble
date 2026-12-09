import {
  participantInputSchema,
  readFraudGuardJson,
  withFraudGuardApi,
} from "@/lib/fraudguard/http";
import { respondToFraudGuardCase } from "@/lib/fraudguard/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ caseId: string }> },
) {
  return withFraudGuardApi(request, async (user) => ({
    case: await respondToFraudGuardCase(
      user,
      (await context.params).caseId,
      participantInputSchema.parse(await readFraudGuardJson(request)),
    ),
  }));
}
