export const domains = ["housing","care","transport","employment","affordability","community"] as const;
export type Domain = typeof domains[number];
export const groups = {
  housing:["entry","bath"],
  care:["shift"],
  transport:["stop","hours","route"],
  employment:["workplace","commute","flexible","remote"],
  affordability:["rent"],
  community:["community"],
} as const;

export type Criterion = typeof groups[Domain][number];
export const criteria = domains.flatMap<Criterion>(domain => groups[domain]);
export const labels: Record<Criterion,string> = {
  entry:"Step-free home entry", bath:"Roll-in shower",
  shift:"Selected shift and support requirements",
  stop:"Stop within radius", hours:"Service hours cover shift",
  route:"Full wheelchair access reported without a route warning",
  workplace:"Step-free workplace", commute:"On-site commute within limit",
  flexible:"Flexible hours", remote:"Remote option",
  rent:"Weekly rent within budget", community:"Accessible community venue nearby",
};

export type Evidence = "Met" | "Unmet" | "Unknown";
export type EvidenceSet = Record<Criterion,Evidence>;
export type Priorities = {
  weights: Record<Domain,number>;
  essential: Criterion[];
  rent: number;
  minutes: number;
  radius: number;
};
export const defaults: Priorities = {
  weights:{housing:25,care:25,transport:20,employment:15,affordability:10,community:5},
  essential:["shift","entry"], rent:500, minutes:45, radius:500,
};

export function evidence(value:boolean | undefined | null):Evidence {
  return value == null ? "Unknown" : value ? "Met" : "Unmet";
}

// No imputation or reweighting around unknowns. Bounds reflect possible outcomes.
export function assess(facts:EvidenceSet, p:Priorities, requireCare=false) {
  const essential = criteria.filter(k => p.essential.includes(k) || (requireCare && k==="shift"));
  const failed = essential.filter(k => facts[k]==="Unmet");
  const missing = essential.filter(k => facts[k]!=="Met" && facts[k]!=="Unmet");
  const parts = domains.map(domain => {
    const keys: readonly Criterion[] = groups[domain];
    const weight = p.weights[domain];
    const met = keys.filter(k => facts[k]==="Met").length;
    const possible = keys.length - keys.filter(k => facts[k]==="Unmet").length;
    return {domain,weight,met,possible,total:keys.length};
  });
  const total = parts.reduce((sum,d)=>sum+d.weight,0);
  const invalid = parts.some(d=>!Number.isInteger(d.weight) || d.weight<0 || d.weight>100);
  const status = failed.length ? "Essential conflict" : missing.length ? "Verify essentials" :
    invalid || !total ? "Choose weights" : "Assessed";
  function points(key:"met"|"possible") {
    return parts.reduce((sum,d)=>sum+d.weight*d[key]/d.total,0)*100/total;
  }
  const range = status==="Assessed" ? {low:points("met"),high:points("possible")} : null;
  return {status,failed,missing,parts,range,total};
}
