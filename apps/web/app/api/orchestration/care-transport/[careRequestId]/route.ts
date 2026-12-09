import { requireApiSession } from "@/lib/api/auth-handler";
import { jsonError, jsonOk } from "@/lib/api/response";
import { assertLocalCareRequestVisibility } from "@/lib/care/access-control";
import { getUnifiedCareTransportState } from "@/lib/orchestration/care-transport-orchestrator";
import { prisma } from "@/lib/prisma";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ careRequestId: string }> },
) {
  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const { careRequestId } = await ctx.params;
  const request = await prisma.careRequest.findUnique({
    where: { id: careRequestId },
    select: {
      participantId: true,
      assignedOrganisationId: true,
      intakeMetadata: true,
    },
  });
  if (!request) return jsonError("Not found", 404);

  try {
    await assertLocalCareRequestVisibility(user, request);
  } catch {
    return jsonError("Not found", 404);
  }

  const state = await getUnifiedCareTransportState(careRequestId);
  return jsonOk({ state });
}
