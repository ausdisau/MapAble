import { districts } from "./districts";
import { assess, criteria, evidence, type Criterion, type EvidenceSet, type Priorities } from "./liveability";

// ABS QuickStats 2021. Published percentages in the same LGA geography as districts.
// Source and denominators in docs/modules/community-benchmarks.md.
const rates:Record<string,number[]> = {
  "16700":[10.1, 6.6, 12.5, 5.1, 35.6],
  "14500":[12.1, 3.8, 4.3, 4.2, 35.2],
  "14000":[11.4, 5.2, 6.7, 4.1, 33.5],
  "18250":[10.3, 6.5, 13.9, 4.4, 34.1],
  "11520":[11.1, 6.1, 10.3, 4.1, 31.7],
  "14170":[10.3, 7, 17.5, 4.3, 30.5],
  "17200":[6.5, 9.5, 38.6, 5.6, 33],
  "10750":[9.9, 5.7, 6.6, 5.8, 31.1],
  "16260":[9.1, 7.2, 11.8, 5.7, 31.1],
  "11570":[11, 6.2, 11.4, 7.2, 42.8],
};
export const indicators = [
  "People 15+ providing unpaid assistance",
  "Employed people using public transport to work",
  "Dwellings with no registered motor vehicle",
  "Unemployment among the labour force",
  "Renter households paying over 30% of income",
  "Median weekly rent",
];

export function median(values:number[]) {
  const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);
  const n=sorted.length;
  if (!n) return null;
  return (sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2;
}

export function community(id:string, regional:boolean) {
  const area=districts.find(a=>a.id===id);
  if (!area || !rates[id]) return null;
  const peers=districts.filter(a=>!regional || area.region===a.region);
  const values=[...rates[id],area.rent];
  const metrics=indicators.map((label,i)=>{
    const samples=peers.map(a=>i===5?a.rent:rates[a.id]?.[i]).filter(Number.isFinite);
    return {label,value:values[i],baseline:median(samples),n:samples.length};
  });
  return {area,metrics,peers};
}

export const accessKeys:Criterion[]=["entry","bath","stop","route","workplace"];
export type Physical = "doors"|"circulation"|"toilet";
export type Home = {sourceKey?:string; id:number; council:string; rent:string; facts:EvidenceSet; context:string; physical?:Partial<Record<Physical,EvidenceSet["entry"]>>};
export function blankHome(id:number,council:string,context:string):Home {
  const facts=Object.fromEntries(criteria.map(k=>[k,"Unknown"])) as EvidenceSet;
  return {id,council,context,rent:"",facts};
}

export function evaluateHome(home:Home,p:Priorities,context:string,requireCare:boolean,mandatory:Physical[]=[]) {
  const facts={...home.facts};
  if(home.context!==context) {
    for(const k of ["shift","stop","hours","route","commute"] as const) facts[k]="Unknown";
  }
  facts.rent=evidence(/^\d{1,5}$/.test(home.rent)?Number(home.rent)<=p.rent:null);
  const met=accessKeys.filter(k=>facts[k]==="Met").length;
  const missing=accessKeys.filter(k=>facts[k]==="Unknown").length;
  const base=assess(facts,p,requireCare);
  const physicalBlocks=mandatory.filter(k=>home.physical?.[k]!=="Met");
  const conflict=physicalBlocks.some(k=>home.physical?.[k]==="Unmet");
  const result=physicalBlocks.length ? {...base,range:null,
    status:conflict || base.failed.length ? "Essential conflict" : "Verify essentials"} : base;
  return {home,facts,met,missing,result,physicalBlocks};
}

export type Evaluated = ReturnType<typeof evaluateHome>;
export function aggregate(rows:Evaluated[]) {
  const ranges=rows.flatMap(r=>r.result.range?[r.result.range]:[]);
  const total=rows.length*accessKeys.length;
  const confirmed=rows.reduce((n,r)=>n+r.met,0);
  const unknown=rows.reduce((n,r)=>n+r.missing,0);
  return {total,confirmed,unknown,scored:ranges.length,
    low:median(ranges.map(r=>r.low)),high:median(ranges.map(r=>r.high))};
}
