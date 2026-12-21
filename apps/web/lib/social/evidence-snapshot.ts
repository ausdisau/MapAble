import { PrismaClient } from "@prisma/client";
import { isTfnswTripPlannerAvailable, tfnswConfig } from "@/lib/config/tfnsw";
import { getDeparturesAtStop } from "@/lib/tfnsw/trip-planner-service";
import type { District } from "./districts";
import { nextDeparture, participants, release, sources } from "./public-evidence";

async function read(url:string) {
  const res=await fetch(url,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7500)});
  if(!res.ok || !res.body) throw new Error("Source unavailable");
  const reader=res.body.getReader();
  const decoder=new TextDecoder();
  let size=0, text="";
  for(;;){
    const {done,value}=await reader.read();
    if(done) return text+decoder.decode();
    size+=value.length;
    if(size>4000000){await reader.cancel();throw new Error("Unexpected source size");}
    text+=decoder.decode(value,{stream:true});
  }
}

async function ndis() {
  if(!release(await read(sources.directory))) return null;
  return read(sources.participants).catch(()=>"");
}

export async function board(stopId:string) {
  if(!isTfnswTripPlannerAvailable() || !/^\d{5,12}$/.test(stopId) ||
    tfnswConfig.baseUrl!=="https://api.transport.nsw.gov.au") return null;
  const parts=new Intl.DateTimeFormat("en-AU",{timeZone:"Australia/Sydney",hourCycle:"h23",
    year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}).formatToParts();
  const part=(name:string)=>parts.find(x=>x.type===name)?.value ?? "";
  const data=await Promise.race([getDeparturesAtStop({stopId,itdDate:part("year")+part("month")+part("day"),
    itdTime:part("hour")+part("minute")}),new Promise<null>(resolve=>setTimeout(()=>resolve(null),8000))]);
  return {stopId,event:nextDeparture(data,Date.now())};
}

async function sandbox() {
  const datasourceUrl=process.env.MAPABLE_HOUSING_POC_READ_URL;
  if(!datasourceUrl) return null;
  const url=new URL(datasourceUrl);
  if(!url.hostname.endsWith(".neon.tech") || !["require","verify-full"].includes(url.searchParams.get("sslmode") ?? "")) return null;
  const db=new PrismaClient({datasourceUrl});
  try {
    const [row]=await db.$queryRaw<Array<{samples:number;stepfree:number;coverage:number}>>`
      SELECT count(*)::int AS samples,
        (count(*) FILTER (WHERE record->'stepFree' = 'true'::jsonb))::int AS stepfree,
        (count(*) FILTER (WHERE jsonb_typeof(record->'workerCoverage') = 'number'))::int AS coverage
      FROM housing_poc.property WHERE synthetic IS TRUE`;
    return row;
  } finally {await db.$disconnect();}
}

export async function evidenceSnapshot(areas:District[]) {
  const [csv,demo]=await Promise.all([ndis().catch(()=>null),sandbox().catch(()=>null)]);
  const totals:Record<string,number|null>={};
  for(const area of areas) {
    try { totals[area.id]=csv ? participants(csv,area.name) : null; }
    catch { totals[area.id]=null; }
  }
  return {totals,demo,checked:new Date().toISOString()};
}
