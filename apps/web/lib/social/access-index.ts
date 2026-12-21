import { districts } from "./districts";
import { aggregate, type Evaluated } from "./benchmarks";
import type { Evidence } from "./liveability";

export const extraChecks = {
  doors:"Doorways accommodate the required clearance",
  circulation:"Internal paths and turning spaces work",
  toilet:"Toilet and transfer space meet requirements",
};

export function boundsFor(checks:Evidence[]) {
  const total=checks.length;
  const met=checks.filter(c=>c==="Met").length;
  const unmet=checks.filter(c=>c==="Unmet").length;
  const unknown=total-met-unmet;
  const low=met+unmet ? 100*met/total : null;
  const high=met+unmet ? 100*(total-unmet)/total : null;
  return {total,met,unmet,unknown,low,high};
}

// These are sample checks, never extrapolated to an LGA population.
export function indexFor(rows:Evaluated[]) {
  const community=boundsFor(rows.flatMap(({facts:f})=>[f.shift,f.stop,f.hours,f.route,f.community]));
  const property=boundsFor(rows.flatMap(({facts:f,home:h})=>[
    f.entry,f.bath,h.physical?.doors??"Unknown",h.physical?.circulation??"Unknown",h.physical?.toilet??"Unknown",
  ]));
  const personal=aggregate(rows);
  return {community,property,personal,homes:rows.length};
}

export function councilIndex(rows:Evaluated[]) {
  return districts.map(area=>{
    const group=rows.filter(r=>r.home.council===area.id);
    return {area,group,index:indexFor(group)};
  });
}
export type IndexResult = ReturnType<typeof indexFor>;
