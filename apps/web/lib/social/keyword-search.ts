import { z } from "zod";
import { districts } from "./districts";
import { indexFor, type councilIndex } from "./access-index";
import { labels } from "./liveability";

export const terms={...labels,doors:"Doorway clearance",circulation:"Turning space",toilet:"Toilet transfer space"};
export const keys=Object.keys(terms) as (keyof typeof terms)[];
export const searchSchema=z.strictObject({
  action:z.enum(["search","clarify"]),
  councils:z.array(z.enum(districts.map(a=>a.name))),
  region:z.enum(["Northern","Inner","Western"]).nullable(),
  must:z.array(z.enum(keys)),
  maximum:z.number().nullable(),
  median:z.number().nullable(),
  properties:z.boolean(),
});
export type Query=z.infer<typeof searchSchema>;
export const empty:Query={action:"search",councils:[],region:null,must:[],maximum:null,median:null,properties:false};
export function validated(input:unknown):Query|null {
  const parsed=searchSchema.safeParse(input);
  if(!parsed.success || parsed.data.action!=="search") return null;
  const q=parsed.data;
  if([q.maximum,q.median].some(n=>n!==null && (!Number.isSafeInteger(n)||n<0||n>99999))) return null;
  return {...q,councils:[...new Set(q.councils)],must:[...new Set(q.must)]};
}

const normal=(s:string)=>s.toLowerCase().replace(/[-‐‑–]/g," ").replace(/\s+/g," ").trim();
export function keywords(text:string):Query|null {
  let s=normal(text);
  if(!s || /\b(no|not|without|except|exclude|over|above|north sydney|at least|more than)\b/.test(s.replace("no steps",""))) return null;
  const q:Query={...empty,councils:[],must:[]};
  const regions=["Northern","Western","Inner"] as const;
  for(const region of regions){
    if(s.includes(region.toLowerCase()+" sydney") || s===region.toLowerCase()){
      if(q.region) return null;
      q.region=region;
      s=s.replace(region.toLowerCase()+" sydney"," ");
    }
  }
  for(const area of districts){
    const name=normal(area.name);
    const station=normal(area.station)+" station";
    if(new RegExp("\\b("+name+"|"+station+")\\b").test(s)) q.councils.push(area.name);
  }
  if(/\b(ryde|macquarie park)\b/.test(s)) q.councils.push("Ryde");
  const features:Partial<Record<keyof typeof terms,RegExp>>={
    entry:/\b(step free|level entry|no steps)\b/,bath:/\b(roll in|accessible shower)\b/,
    doors:/\b(wide doors?|doorways?|door clearance)\b/,toilet:/\btoilet\b/,
    circulation:/\b(turning|circulation) space\b/,remote:/\b(remote|work from home)\b/,
    flexible:/\bflexible hours\b/,shift:/\b(shift coverage|personal care|care coverage)\b/,
    route:/\b(accessible transport|wheelchair access on route)\b/,stop:/\b(near transport|near a stop)\b/,
    hours:/\bservice hours\b/,workplace:/\baccessible workplace\b/,community:/\bcommunity venue\b/,
    commute:/\bcommute limit\b/,rent:/\bwithin budget\b/,
  };
  for(const k of keys) if(features[k]?.test(s)) q.must.push(k);
  if(s.includes(" or ") && q.must.length>1 && q.councils.length<2) return null;
  if(/\b(studio|bedrooms?|pets?|garage|parking|pool|stairs|furnished|vacancies|vacant)\b/.test(s)) return null;
  const amount=s.match(/(under|below|less than|up to|at most|max(?:imum)?|rent|<=|<)?\s*\$?\s*(\d+)\b/);
  if(amount){
    if((s.match(/\d+/g)??[]).length!==1 || /\d\s*(m\b|metres|minutes|beds?|bedrooms?|%)|[>]/.test(s) ||
        !(/[$]|rent|weekly|per week/.test(s))) return null;
    const cap=Number(amount[2])-Number(["under","below","less than","<"].includes(amount[1]));
    if(s.includes("median")) q.median=cap;
    else q.maximum=cap;
  }
  q.properties=/\b(homes?|properties|property|apartments?|rentals?)\b/.test(s.replace("work from home",""));
  if(!q.councils.length && !q.region && !q.must.length && q.maximum===null && q.median===null &&
    !q.properties && !/^(all |show )?(councils|communities|areas)$/.test(s)) return null;
  return validated(q);
}

export function matching(q:Query, entries:ReturnType<typeof councilIndex>){
  const homes=q.properties || q.maximum!==null || q.must.length>0;
  const places=districts.filter(a=>(!q.region || q.region===a.region) &&
    (!q.councils.length || q.councils.includes(a.name)) && (q.median===null || a.rent<=q.median));
  const results=entries.filter(e=>places.some(p=>p.id===e.area.id)).map(e=>{
    const group=e.group.filter(({home,facts})=>{
      const known=home.rent!=="" || Object.values(facts).some(v=>v!=="Unknown") ||
        Object.values(home.physical??{}).some(v=>v!=="Unknown");
      if(!known) return false;
      if(q.maximum!==null && (!/^\d{1,5}$/.test(home.rent)|| Number(home.rent)>q.maximum)) return false;
      return q.must.every(k=>(k==="doors"||k==="toilet"||k==="circulation"?home.physical?.[k]:facts[k])==="Met");
    });
    return {...e,group,index:indexFor(group)};
  });
  const areas=places.filter(a=>!homes || results.some(e=>e.area.id===a.id && e.group.length>0));
  return {areas,entries:results,homes,found:results.flatMap(e=>e.group)};
}
