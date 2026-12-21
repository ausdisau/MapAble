import { z } from "zod";

import { checkIpRateLimit } from "@/lib/api/ip-rate-limit";
import { assistantEnabled, previewUser } from "@/lib/social/preview-access";

export const runtime = "nodejs";
const input = z.strictObject({mode:z.literal("observatory").optional(),consent:z.literal(true), message:z.string().trim().min(1).max(400)});

function reply(data:unknown,status:number) {
  return Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
}

export async function POST(req:Request) {
  if (!assistantEnabled()) return reply({},404);
  if (req.headers.get("origin")!==new URL(req.url).origin ||
      req.headers.get("content-type")?.split(";")[0]!=="application/json") return reply({},403);
  const id = await previewUser();
  if (!id) return reply({},404);
  if (!checkIpRateLimit("social-preview:"+id,{max:6,windowMs:60000})) return reply({},429);
  const length = Number(req.headers.get("content-length"));
  if (!Number.isInteger(length) || length<1 || length>4096) return reply({},413);
  const body = input.safeParse(await req.json().catch(()=>null));
  if (!body.success) return reply({},400);
  try {

    const signal = AbortSignal.any([req.signal,AbortSignal.timeout(20000)]);
    if(body.data.mode==="observatory"){
      if(process.env.MAPABLE_PUBLIC_EVIDENCE!=="true") return reply({},404);
      const {interpretFilters}=await import("@/lib/social/observatory-agent");
      return reply(await interpretFilters(body.data.message,signal),200);
    }
    const {interpretTurn}=await import("@/lib/social/search-agent");
    return reply(await interpretTurn(body.data.message,signal),200);
  } catch {
    return reply({},503);
  }
}
