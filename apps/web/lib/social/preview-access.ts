import { getMapAbleIntelligenceConfig } from "@/intelligence/config";
import { getCurrentUser } from "@/lib/auth/current-user";

export async function previewUser() {
  if (process.env.MAPABLE_SHIFT_PREVIEW !== "true" || process.env.VERCEL_ENV === "production") return null;
  const user = await getCurrentUser();
  const invited = process.env.MAPABLE_SHIFT_PREVIEW_USERS?.split(",").map(id=>id.trim()).filter(Boolean);
  return user && invited?.includes(user.id) ? user.id : null;
}

export function assistantEnabled() {
  const c = getMapAbleIntelligenceConfig();
  return Boolean(c.modelReasoningEnabled && c.modules.core && c.modules.care && c.modules.transport &&
    c.modules.jobs && c.modules.access && process.env.MAPABLE_SOCIAL_AGENT === "true" &&
    process.env.MAPABLE_SOCIAL_MODEL?.trim() && process.env.VERCEL_ENV !== "production");
}
