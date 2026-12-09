import { z } from "zod";

import { withFraudGuardApi } from "@/lib/fraudguard/http";
import { listFraudGuardCases } from "@/lib/fraudguard/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withFraudGuardApi(request, (user) => {
    const cursor = z
      .string()
      .max(100)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional()
      .parse(new URL(request.url).searchParams.get("cursor") ?? undefined);
    return listFraudGuardCases(user, cursor);
  });
}
