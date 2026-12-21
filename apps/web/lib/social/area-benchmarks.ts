import { census, sourceG18 } from "./g18-2021";
import { community, indicators } from "./benchmarks";
import { districts } from "./districts";

const codes = ["","NSW","VIC","QLD","SA","WA","TAS","NT","ACT","OT"];
export const areas = census.map(([id,name,need,total,unstated]) => ({
  id, name, need, total, unstated, state:codes[Number(id[0])],
})).sort((a,b)=>a.name.localeCompare(b.name,"en-AU") || a.id.localeCompare(b.id));
export type Area = typeof areas[number];
const quick = new Map(districts.map(d=>[d.id,community(d.id,false)!.metrics]));
export const pilot = areas.filter(a=>quick.has(a.id));
export const quickUrl = (id:string)=>"https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA"+id;

// ABS QuickStats 2021, general community, LGA16700 NSW and Australia columns.
const state = [11.5,4,9,4.9,35.5,420];
const australia = [11.9,4.6,7.3,5.1,32.2,375];
const notes = [
  "Unpaid help for disability, a health condition or old age in the preceding fortnight. It does not measure paid shift availability.",
  "Includes journeys using public transport for any leg on Census day. Pandemic restrictions affected travel. Route accessibility is unknown.",
  "Occupied private dwellings without a registered vehicle. This does not measure access to public transport.",
  "Unemployed people as a share of the labour force. Local vacancies and workplace accessibility are unknown.",
  "Share of renter households above the 30% threshold. Households with indeterminate costs or income remain in the denominator.",
  "Weekly rent in 2021 Australian dollars, excluding rent-free dwellings. Current asking rents can differ.",
];
export const measures = [
  {label:"Core activity assistance",note:"Residents who reported needing help with core activities, as a share of all residents. This cannot establish unmet need or available services."},
  {label:"Assistance need unstated",note:"Residents without a stated response, as a share of all residents. A high share makes assistance estimates harder to interpret."},
  ...indicators.map((label,i)=>({label,note:notes[i]})),
];
export const nationalGroups = {all:"Australian LGA median",state:"State or territory LGA median",similar:"Similar population median"};
export const localGroups = {pilot:"Ten-area median",region:"Catchment median",nsw:"NSW published figure",aus:"Australian published figure"};
export type Group = keyof typeof nationalGroups | keyof typeof localGroups;
export const groups = {...nationalGroups,...localGroups};
export function unit(metric:number){return metric===7?"A$/week":"%";}
export function display(v:number|null,metric:number,gap=false) {
  if(v===null) return "Unavailable";
  const money=metric===7;
  const magnitude=Number(Math.abs(v).toFixed(money?1:2));
  const sign=magnitude===0?"":v<0?"−":gap?"+":"";
  return sign+(money?"$"+magnitude.toLocaleString("en-AU"):magnitude.toFixed(2)+(gap?" pp":"%"));
}
export function quantile(sorted:number[],fraction:number){
  if(!sorted.length) return null;
  const x=(sorted.length-1)*fraction;
  const i=Math.floor(x);
  return sorted[i]+(x-i)*((sorted[i+1]??sorted[i])-sorted[i]);
}
export function benchmark(id:string,metric:number,group:Group){
  const local=metric>=2;
  const area=(local?pilot:areas).find(a=>a.id===id);
  if(!area || !Number.isInteger(metric) || !measures[metric] ||
    !Object.prototype.hasOwnProperty.call(local?localGroups:nationalGroups,group)) throw new Error("Incompatible cohort");
  const region=districts.find(a=>a.id===id)?.region;
  const cohort=(local?pilot:areas).filter(a=>{
    if(group==="region") return districts.some(d=>d.id===a.id && d.region===region);
    if(group==="state") return a.state===area.state;
    if(group==="similar") return a.total>=area.total/2 && a.total<=area.total*2;
    return true;
  });
  const rows=cohort.map(a=>({
    ...a,value:local?quick.get(a.id)![metric-2].value:100*(metric===0?a.need:a.unstated)/a.total,
  }));
  const values=rows.map(a=>a.value).sort((a,b)=>a-b);
  const selected=rows.find(a=>a.id===id)!;
  const published=group==="nsw"||group==="aus";
  const reference=group==="nsw"?state[metric-2]:group==="aus"?australia[metric-2]:
    rows.length<3?null:quantile(values,.5);
  return {area:selected,metric,group,rows,reference,published,region,
    delta:reference===null?null:selected.value-reference,
    q1:rows.length<3?null:quantile(values,.25),q3:rows.length<3?null:quantile(values,.75)};
}

export type Report=ReturnType<typeof benchmark>;
export function csv(report:Report){
  const {rows,group,reference,metric}=report;
  const round=(x:number|null)=>x===null?"":x.toFixed(5);
  const header=["LGA2021","Area","State","Period","Indicator","Value","Unit","Benchmark","Reference",
    "Difference","Difference unit","Focus LGA","Areas displayed","People needing assistance","Total residents","Unstated","Source","Reference source","Licence"];
  const data=rows.map(a=>[a.id,a.name,a.state,2021,measures[metric].label,round(a.value),unit(metric),
    groups[group],round(reference),round(reference===null?null:a.value-reference),metric===7?"A$/week":"percentage points",
    report.area.id,rows.length,a.need,a.total,a.unstated,metric<2?sourceG18:quickUrl(a.id),
    report.published?quickUrl("16700"):"Derived from area rows","ABS © Commonwealth of Australia CC BY 4.0"]);
  return [header,...data].map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(",")).join("\r\n");
}

export function comparePair(leftId:string,rightId:string) {
  const left=areas.find(a=>a.id===leftId);
  const right=areas.find(a=>a.id===rightId);
  if(!left||!right||leftId===rightId) throw new Error("Choose two distinct areas");
  const pairValue=(a:Area,i:number)=>i<2?100*(i===0?a.need:a.unstated)/a.total:
    quick.get(a.id)?.[i-2]?.value??null;
  return measures.map(({label},i)=>{
    const a=pairValue(left,i);
    const b=pairValue(right,i);
    return {label,a,b,gap:a===null||b===null?null:a-b};
  });
}
