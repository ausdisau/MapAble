import { PrismaClient } from "@prisma/client";
import { fields } from "../../lib/housing/pipeline";

const url=process.env.PROPERTY_REVIEW_DATABASE_URL;
if(!url || !new URL(url).hostname.endsWith(".neon.tech") ||
  !["require","verify-full"].includes(new URL(url).searchParams.get("sslmode")??"") ||
  process.env.VERCEL_ENV==="production") throw new Error("Expected a non-production reviewer login");
const db=new PrismaClient({datasourceUrl:url});

async function review(){
  const [action,ref,version,evidence]=process.argv.slice(2);
  if(action==="queue"){
    const wanted=ref?ref.split(","):[];
    if(wanted.some(k=>!fields.some(f=>f===k))) throw new Error();
    const target=fields.flatMap(f=>[Number(wanted.includes(f)),0]);
    const rows=await db.$queryRaw`
      SELECT ref,revision,url,lga,synthetic,claims,observed,expires,decision,valid_until
      FROM housing_index.current_review
      WHERE decision IS NULL OR valid_until<=now()
      ORDER BY features <-> ${JSON.stringify(target)}::public.vector,ref LIMIT 100`;
    console.log(JSON.stringify(rows,null,2));
    return;
  }
  if(!["confirm","reject","revoke"].includes(action) || !ref || !evidence ||
     !/^[1-9]\d*$/.test(version) || !/^[A-Za-z0-9_-]{6,80}$/.test(evidence)) throw new Error();
  await db.$executeRaw`SELECT housing_index.decide(${ref},${Number(version)}::int,${action},${evidence})`;
  console.log("Decision recorded");
}
review().catch(()=>{
  console.error("Review failed. Check access, reference, revision, decision and evidence ID.");
  process.exitCode=1;
}).finally(()=>db.$disconnect());
