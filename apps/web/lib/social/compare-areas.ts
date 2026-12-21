import type { SiteRows } from "@/lib/care/shift-overlay";
import type { Opportunities } from "./sample-opportunities";
import { assess, evidence, type EvidenceSet, type Priorities } from "./liveability";

const neighbourhoods: Partial<Record<string,{rent:number; community:boolean | null}>> = {
  "Demo North":{rent:560,community:true},
  "Demo East":{rent:460,community:null},
  "Demo South":{rent:390,community:false},
};

export function compareAreas(rows:SiteRows, jobs:Opportunities, p:Priorities, requireCare:boolean) {
  return rows.map(row => {
    const job = jobs[row.area];
    const t = row.transit;
    const place = neighbourhoods[row.area];
    const facts: EvidenceSet = {
      entry: evidence(row.entry==="Step-free" ? true : row.entry==="Steps" ? false : null),
      bath: evidence(row.bath==="Roll-in" ? true : row.bath==="Bath only" ? false : null),
      shift: evidence(row.slot.state==="Reported" ? true : row.slot.state==="Gap" ? false : null),
      stop: evidence(row.metres<=p.radius),
      hours: evidence(row.span),
      route: evidence(!t ? null : t.cancelled ? false :
        t.alert || t.access!=="full" || t.delay!==0 ? null : true),
      workplace: evidence(job?.stepFree),
      commute: evidence(job?.minutes == null ? null : job.minutes<=p.minutes),
      flexible: evidence(job?.flexible),
      remote: evidence(job?.remote),
      rent: evidence(place ? place.rent<=p.rent : null),
      community: evidence(place?.community),
    };
    return {...row,job,place,facts,result:assess(facts,p,requireCare)};
  });
}

export type Comparison = ReturnType<typeof compareAreas>;
