import { checkIpRateLimit } from "@/lib/api/ip-rate-limit";
import { previewUser } from "@/lib/social/preview-access";
import { district } from "@/lib/social/districts";
import { board } from "@/lib/social/evidence-snapshot";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(req:Request) {
  const reply=(data:unknown,status:number)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
  if(process.env.MAPABLE_PUBLIC_EVIDENCE!=="true") return reply({},404);
  const user=await previewUser();
  const area=district(new URL(req.url).searchParams.get("lga") ?? "");
  if(!user || !area) return reply({},404);
  if(!checkIpRateLimit("evidence:"+user,{max:15,windowMs:60000})) return reply({},429);
  const response=await board(area.stop).catch(()=>null);
  if(!response?.event) return reply({},503);
  return reply({id:area.id,stop:area.stop,...response.event},200);
}
