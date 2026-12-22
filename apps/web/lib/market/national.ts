import {batch0} from "./areas-0";
import {batch1} from "./areas-1";
import {batch2} from "./areas-2";
import {batch3} from "./areas-3";
import {transportSources} from "./sources";
import {sda} from "./sda";


export const stateNames = ["","NSW","VIC","QLD","SA","WA","TAS","NT","ACT","OT"];
// Jobs and Skills Australia, Nov 2026 IVI, p.4. Jurisdiction context only.
export const advertisements = [null,59900,43500,47500,14200,27200,3300,2600,4500,null];
export const domains = ["Care","Transport","Employment","Housing","Infrastructure"] as const;
export type Domain = typeof domains[number];
export const directory = [...batch0,...batch1,...batch2,...batch3].map(row=>{
  const [id,name,population,censusId,participants,district,providers,employers,healthEmployers,approvals,
    hospitals,sites,transportHa,medicalHa,stops,yes,no,unknown,need,people,noCar,dwellings,rented,tenure,
    unemployed,labourForce,unpaid,commuters]=row;
  const share=(x:number|null,n:number|null)=>x===null||!n?null:100*x/n;
  return {id,name,state:stateNames[Number(id[0])],population,censusId,district,providers,
    values:{population,approvalsRate:approvals===null||!population?null:1000*approvals/population,participants,employers,healthEmployers,approvals,hospitals,sites,transportHa,medicalHa,stops,yes,no,unknown,
      need,needRate:share(need,people),vehicleRate:share(noCar,dwellings),rented,rentRate:share(rented,tenure),
      unemployed,jobRate:share(unemployed,labourForce),unpaid,commuters}};
}).sort((a,b)=>a.name.localeCompare(b.name,"en-AU")||a.id.localeCompare(b.id));
export type Area=typeof directory[number];
export type Key=keyof Area["values"];
export type Value=Area["values"][Key];
export const lookup=new Map(directory.map(a=>[a.id,a]));
type Definition={label:string; period:string; kind:"Supply"|"Demand"|"Context"; note:string; unit?:string};
const old="2021 Census · LGA 2021";
const firms="ABS · June 2026";
const timetable="GTFS · 22 Dec 2026";
const land="ABS · LGA 2026";
const flag="Explicit stop flag only. A stop flag cannot confirm the path, vehicle or a particular trip.";
export const definitions:Record<Key,Definition>={
  population:{label:"Estimated residents",kind:"Context",period:"ABS · Jun 2025 · LGA 2025",note:"All residents. This is planning context only. Area population does not measure demand for disability supports."},
  approvalsRate:{label:"Approvals per 1,000 residents",kind:"Context",period:"Jul–Oct 2026 approvals · Jun 2025 population",unit:"per 1,000",note:"Four months of dwelling approvals relative to the earlier population on the same LGA 2025 geography. This is not an annual rate or an accessible housing estimate."},
  participants:{label:"NDIS participants",kind:"Demand",period:"NDIA · Sep 2026 · LGA 2020",note:"Participants by recorded residence. Participation measures scheme use, not unmet support hours. Suppressed counts remain below 11."},
  healthEmployers:{label:"Health and social assistance employers",kind:"Supply",period:firms,note:"Trading employers in the broad sector. Excludes government and most household-serving charities. No confirmation of disability services or available staff."},
  unpaid:{label:"People giving unpaid help",kind:"Context",period:old,note:"Residents aged 15+ giving unpaid assistance for disability, health or ageing in the preceding two weeks."},
  need:{label:"Residents needing core assistance",kind:"Demand",period:old,note:"People reporting a core activity need. This cannot determine personal eligibility or the number of paid hours required."},
  needRate:{label:"Core assistance share",kind:"Context",period:old,unit:"%",note:"Residents reporting a core assistance need divided by all residents, including unstated responses. A planning indicator only."},
  stops:{label:"Scheduled pickup stops",kind:"Supply",period:timetable,note:"Distinct stop or platform records with a regular pickup in the included feeds for one holiday-period Tuesday. Missing coverage is unknown."},
  yes:{label:"Boarding flagged accessible",kind:"Supply",period:timetable,note:flag},
  no:{label:"Boarding flagged inaccessible",kind:"Context",period:timetable,note:flag},
  unknown:{label:"Boarding flag unknown",kind:"Context",period:timetable,note:"Blank or unspecified on the stop record. No parent stop inference."},
  commuters:{label:"Identifiable public transport commuters",kind:"Demand",period:old,note:"Census-day travel to work by train, bus, tram or ferry in identifiable categories. Some multimodal journeys cannot be identified. Pandemic conditions affected travel."},
  vehicleRate:{label:"Dwellings without a vehicle",kind:"Context",period:old,unit:"%",note:"Occupied private dwellings with no registered motor vehicle. Not a count of people seeking accessible transport."},
  employers:{label:"Employing businesses",kind:"Supply",period:firms,note:"Reported positive employment bands, counted once per business location allocation. These are potential employers, not vacancies."},
  unemployed:{label:"Unemployed residents",kind:"Demand",period:old,note:"A historical indicator of people seeking work. Covers residents in the labour force aged 15+."},
  jobRate:{label:"Unemployment share",kind:"Context",period:old,unit:"%",note:"Unemployed residents aged 15+ as a percentage of the Census labour force. This is a historical Census measure."},
  approvals:{label:"Dwelling approvals",kind:"Supply",period:"ABS · Jul–Oct 2026 · LGA 2025",note:"Dwelling units approved in four months. Nil or rounded values may be zero. Completion, accessibility and vacancy require separate evidence."},
  rented:{label:"Rented dwellings",kind:"Demand",period:old,note:"Occupied rental stock indicates realised rental demand. It does not estimate households looking for a home."},
  rentRate:{label:"Rented share",kind:"Context",period:old,unit:"%",note:"Rented dwellings as a share of occupied private dwellings in the tenure table."},
  sites:{label:"Changing Places locations",kind:"Supply",period:"Directory · 22 Dec 2026",note:"Distinct mapped coordinates in the Changing Places directory. Zero means no matched coordinate. Confirm opening, maintenance, access and equipment with the venue."},
  hospitals:{label:"Public hospital reporting units",kind:"Supply",period:"AIHW · 9 Dec 2026",note:"Public hospital reporting units not marked closed, grouped by published coordinates. A unit may share a campus. Zero refers only to this dataset."},
  transportHa:{label:"Transport land",kind:"Context",period:land,unit:"ha",note:"Area of transport-classified mesh blocks including major roads, airports and rail. It does not measure service frequency or accessibility."},
  medicalHa:{label:"Hospital and medical land",kind:"Context",period:land,unit:"ha",note:"Area of mesh blocks with predominantly hospital or medical uses, potentially including aged care. Land area cannot measure accessible capacity."},
};
export const fields:Record<Domain,Key[]>={
  Care:["participants","healthEmployers","need","unpaid","needRate","population"],
  Transport:["stops","yes","no","unknown","commuters","vehicleRate","transportHa","population"],
  Employment:["employers","unemployed","jobRate","population"],
  Housing:["approvals","approvalsRate","rented","rentRate","population"],
  Infrastructure:["sites","hospitals","need","needRate","medicalHa","population"],
};
export const number=(n:number)=>n.toLocaleString("en-AU",{maximumFractionDigits:2});
export function show(v:Value,key?:Key){
  if(v===null) return "Unavailable";
  if(v==="<11") return "Fewer than 11";
  const suffix=key&&definitions[key].unit;
  return number(v)+(suffix==="%"?"%":suffix?" "+suffix:"");
}
export type Scope="Australia"|"Jurisdiction"|"Similar population";
export function cohort(area:Area,scope:Scope){
  return directory.filter(a=>scope==="Australia" || (scope==="Jurisdiction"?a.state===area.state:
    a.population>=area.population/2&&a.population<=area.population*2));
}
export function summary(areas:Area[],key:Key){
  const values=areas.map(a=>a.values[key]).filter((x):x is number=>typeof x==="number").sort((a,b)=>a-b);
  const n=values.length;
  return {n,median:n<3?null:(values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2};
}
// Never include a regional provider count in an additive LGA export.
const quote=(v:Value|string)=>'"'+String(v??"").replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
function csv(rows:(Value|string)[][]){
  return rows.map(row=>row.map(quote).join(",")).join("\r\n");
}
export function exportAreas(areas:Area[]){
  const keys=Object.keys(definitions) as Key[];
  return csv([["LGA 2026","Area","State","Census LGA 2021","NDIA service district Sep 2026",
    "Transport data credit","Transport source","Source credits",...keys.map(k=>[definitions[k].label,definitions[k].unit??"count",definitions[k].period].join(" · "))],
    ...areas.map(a=>[a.id,a.name,a.state,a.censusId,a.district,
      transportSources[Number(a.id[0])-1]?.[0]??null,transportSources[Number(a.id[0])-1]?.[1]??null,
      "ABS © Commonwealth of Australia, NDIA © National Disability Insurance Scheme Agency 2013, CC BY 4.0. AIHW MyHospitals and Changing Places. Derived aggregates.",
      ...keys.map(k=>a.values[k])])]);
}
export const exportSda=()=>csv([["State","SA3 2016","People using SDA Sep 2026","Eligible not using Sep 2026","Enrolled dwellings Sep 2026","Source"],
  ...sda.map(row=>[...row,"NDIA © National Disability Insurance Scheme Agency 2013 · CC BY 4.0 · aggregated"])]);
