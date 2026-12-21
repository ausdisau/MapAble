import { PrismaClient } from "@prisma/client";
import { districts } from "../../lib/social/districts";
import { discover,extract,manifest,scrape,type Source } from "../../lib/housing/pipeline";

const env=process.env;
const demo=env.PROPERTY_MODE==="synthetic";
const url=env.PROPERTY_DATABASE_URL;
if(!url || !new URL(url).hostname.endsWith(".neon.tech") ||
  !["require","verify-full"].includes(new URL(url).searchParams.get("sslmode")??"") ||
  !["synthetic","authorised"].includes(env.PROPERTY_MODE??"") || env.VERCEL_ENV==="production")
  throw new Error("Expected an explicit non-production property database and mode");
const db=new PrismaClient({datasourceUrl:url});

async function save(s:Source,markdown:string,time:Date){
  const x=extract(markdown);
  const expires=new Date(Math.min(Date.parse(s.until),time.getTime()+86400000));
  if(expires.getTime()<=Date.now()) throw new Error("Expired");
  const [result]=await db.$queryRaw<Array<{rev:number|null}>>`
    SELECT housing_index.observe(${s.ref},${s.url},${s.lga},${demo},${x.hash},
    ${JSON.stringify(x.claims)}::jsonb,${JSON.stringify(x.vector)}::public.vector,
    ${time}::timestamptz,${expires}::timestamptz,${x.withdrawn}) AS rev`;
  if(!result.rev) throw new Error("Stale or conflicting identity");
}

async function cycle(){
  const [config]=await db.$queryRaw<Array<{synthetic:boolean}>>`SELECT synthetic FROM housing_index.settings`;
  if(config?.synthetic!==demo) throw new Error("Database mode mismatch");
  if(!demo && (!env.EXA_API_KEY || !env.FIRECRAWL_API_KEY)) throw new Error("Missing provider keys");
  const approved=demo?[]:manifest.parse(JSON.parse(env.PROPERTY_SOURCES??"[]"));
  let processed=0, failures=0, discoveries=0;
  for(const area of districts){
    if(demo){
      const ref="demo-"+area.id;
      await save({ref,lga:area.id,url:"https://demo.invalid/"+ref,permission:"synthetic",
        until:new Date(Date.now()+86400000).toISOString()},
        "Synthetic example "+area.id+". Step-free entrance. Roll-in shower. Wide doorways.",new Date());
      processed++;
      continue;
    }
    const allowed=approved.filter(s=>s.lga===area.id && Date.parse(s.until)>Date.now());
    if(!allowed.length) continue;
    let first:Source[]=[];
    try {first=await discover(area.name,allowed,env.EXA_API_KEY!); discoveries+=first.length;}
    catch {failures++;}
    for(const s of new Set([...first,...allowed])){
      try {
        const start=new Date();
        await save(s,await scrape(s,env.FIRECRAWL_API_KEY!),start);
        processed++;
      } catch {failures++;}
    }
  }
  console.log({processed,failures,discoveries,demo});
  if(!processed || failures) throw new Error("Incomplete refresh");
}

async function main(){
  const watch=process.argv.includes("--watch");
  do{
    try {await cycle();}
    catch {
      console.error("Property refresh incomplete. Check source permissions, keys and database health.");
      if(!watch) process.exitCode=1;
    }
    if(watch) await new Promise(resolve=>setTimeout(resolve,6*3600000));
  }while(watch);
}
main().catch(()=>{process.exitCode=1;}).finally(()=>db.$disconnect());
