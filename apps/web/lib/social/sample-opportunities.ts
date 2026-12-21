import { createJobSchema } from "@/lib/validation/jobs";

// Fictional opportunities only. No participant, employer or application records.
function opportunity(location:string, title:string, lat:number, lng:number,
  minutes:number | null,
  stepFree:boolean | null, flexibleHours:boolean, remoteAllowed:boolean) {
  const job = createJobSchema.parse({
    employerOrganisationId:"simulation", title, description:"Example role for the liveability preview.",
    employmentType:"part_time", location, flexibleHours, remoteAllowed,
    accessibilityFeatures:{stepFree},
  });
  return {title:job.title, type:job.employmentType, flexible:job.flexibleHours, remote:job.remoteAllowed,
    stepFree, lat, lng, minutes};
}

export const sampleOpportunities = {
  "Demo North":opportunity("Demo North","Library assistant",-33.812,151.168,35,true,true,false),
  "Demo East":opportunity("Demo East","Digital editor",-33.831,151.198,null,null,true,true),
  "Demo South":opportunity("Demo South","Office assistant",-33.861,151.164,55,false,false,false),
};
export type Opportunities = Partial<Record<string,ReturnType<typeof opportunity>>>;
