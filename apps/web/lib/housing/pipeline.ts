import { createHash } from "node:crypto";
import { z } from "zod";
import { districts } from "../social/districts";

const rules = {
  entry:[/\b(?:step[- ]free (?:entry|entrance|access)|level entry)\b/i,/\b(?:steps? required|stairs only|no step[- ]free (?:entry|entrance|access))\b/i],
  bath:[/\b(?:roll[- ]in|hobless|level access) shower\b/i,/\b(?:shower over bath|bath only|no roll[- ]in shower)\b/i],
  doors:[/\b(?:wide doorways|widened doors)\b/i,/\bnarrow doorways\b/i],
  circulation:[/\b(?:wheelchair turning space|wheelchair circulation space)\b/i,/\b(?:limited turning space|no wheelchair turning space)\b/i],
  toilet:[/\b(?:accessible toilet|toilet transfer space)\b/i,/\b(?:no transfer space|inaccessible toilet)\b/i],
};
export const fields=Object.keys(rules) as (keyof typeof rules)[];
export function extract(markdown:string){
  const lines=markdown.split(/[.!?\n;]+/).map(t=>t.replace(/[*_#]/g,"").trim());
  const claims=fields.map(field=>{
    const [positive,negative]=rules[field];
    const relevant=lines.filter(line=>positive.test(line)||negative.test(line));
    const matches=relevant.map(line=>{
      if(/\b(may|potential|planned|proposed|could|optional|nearby|shared|subject to|future)\b/i.test(line)) return 0;
      if(negative.test(line)) return -1;
      return /\b(no|without|not|never|lacks|except)\b/i.test(line)?0:1;
    });
    const sign=matches.length && matches.every(n=>n===matches[0])?matches[0]:0;
    return [field,sign===1?"reported":sign===-1?"barrier":"unknown"] as const;
  });
  const vector=claims.flatMap(([,v])=>[Number(v==="reported"),Number(v==="barrier")]);
  return {
    claims:Object.fromEntries(claims), vector,
    hash:createHash("sha256").update(markdown.trim()).digest("hex"),
    withdrawn:/\b(leased|withdrawn|no longer available|listing expired|already rented)\b/i.test(markdown),
  };
}

const source=z.strictObject({
  ref:z.string().regex(/^[a-z0-9_-]{1,64}$/),
  url:z.string().url().refine(s=>{
    const u=new URL(s);
    return u.protocol==="https:" && u.href===s && !u.username && !u.password && !u.port &&
      !u.search && !u.hash && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname) &&
      !u.hostname.endsWith(".internal") && u.pathname.length>1;
  }),
  lga:z.enum(districts.map(d=>d.id)),
  permission:z.string().min(6),until:z.iso.datetime(),
});
export const manifest=z.array(source).min(1).max(100).refine(a=>
  new Set(a.map(s=>s.ref)).size===a.length && new Set(a.map(s=>s.url)).size===a.length);
export type Source=z.infer<typeof source>;

async function post(endpoint:string,key:string,body:unknown){
  const res=await fetch(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(45000),
    headers:{"content-type":"application/json",...(endpoint==="https://api.exa.ai/search"?{"x-api-key":key}:{authorization:"Bearer "+key})},body:JSON.stringify(body)});
  if(!res.ok) throw new Error("Provider HTTP "+res.status);
  return res.json();
}

export async function discover(area:string,approved:Source[],key:string){
  const includeDomains=Array.from(new Set(approved.map(s=>new URL(s.url).hostname)));
  const payload=await post("https://api.exa.ai/search",key,{
    query:area+" NSW rental housing step free entry accessible bathroom vacancy",
    type:"auto",includeDomains,numResults:10,
  });
  const result=z.object({results:z.array(z.object({url:z.string()}))}).parse(payload);
  const found=new Set(result.results.map(r=>r.url));
  // Search engine results cannot expand the authorised inventory.
  return approved.filter(s=>found.has(s.url));
}

export async function scrape(item:Source,key:string){
  if(Date.parse(item.until)<=Date.now()) throw new Error("Permission expired");
  const response=await post("https://api.firecrawl.dev/v2/scrape",key,{
    url:item.url,formats:["markdown"],onlyMainContent:true,maxAge:0,proxy:"basic",
  });
  const {data}=z.object({success:z.literal(true),data:z.object({
    markdown:z.string().trim().min(40).max(200000),
    metadata:z.object({statusCode:z.literal(200),url:z.literal(item.url),sourceURL:z.literal(item.url)}),
  })}).parse(response);
  return data.markdown;
}
