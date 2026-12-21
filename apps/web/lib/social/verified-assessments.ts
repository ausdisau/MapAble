import { createPublicKey, verify } from "node:crypto";
import { z } from "zod";
import { district } from "./districts";

const check=z.enum(["met","unmet","unknown"]);
const assessment=z.strictObject({
  property:z.string().regex(/^[a-f0-9]{32}$/),
  council:z.string().refine(id=>Boolean(district(id))),
  evidence:z.string().regex(/^[a-f0-9]{64}$/),
  inspected:z.number().int().positive(), expires:z.number().int().positive(),
  reviewed:z.literal(true), consent:z.literal("aggregate"),
  entry:check,bath:check,doors:check,circulation:check,toilet:check,
});
const batch=z.strictObject({
  purpose:z.literal("mapable-inspections-v1"),
  issued:z.number().int().positive(),expires:z.number().int().positive(),
  records:z.array(assessment).min(1).max(5000),
});
export type Summary={homes:number;met:number;unmet:number;unknown:number};
export type Verified={issued:number;expires:number;areas:Record<string,Summary>};

// Keys come from trusted deployment configuration only. Never return row-level data.
export function readAssessments(raw:string,signature:string,pem:string,now:number):Verified|null {
  try {
    if(!raw || raw.length>3000000 || !Number.isSafeInteger(now)) return null;
    const key=createPublicKey(pem);
    if(key.asymmetricKeyType!=="ed25519" ||
      !verify(null,Buffer.from(raw),key,Buffer.from(signature,"base64"))) return null;
    const data=batch.parse(JSON.parse(raw));
    const day=86400000;
    if(data.issued>now || data.expires<=now || data.expires-data.issued>30*day) return null;
    const ids=new Set<string>(), proofs=new Set<string>();
    const areas:Record<string,Summary>={};
    for(const row of data.records){
      if(row.inspected>data.issued || row.expires<data.expires || row.expires-row.inspected>365*day ||
        ids.has(row.property) || proofs.has(row.evidence)) return null;
      ids.add(row.property); proofs.add(row.evidence);
      const group=areas[row.council]??={homes:0,met:0,unmet:0,unknown:0};
      group.homes++;
      for(const value of [row.entry,row.bath,row.doors,row.circulation,row.toilet]) group[value]++;
    }
    for(const id of Object.keys(areas)) if(areas[id].homes<5) delete areas[id];
    return {issued:data.issued,expires:data.expires,areas};
  } catch {return null;}
}

export function configuredAssessments(){
  const e=process.env;
  return readAssessments(e.OBSERVATORY_BATCH??"",e.OBSERVATORY_SIGNATURE??"",
    (e.OBSERVATORY_REVIEWER_PEM??"").replace(/\\n/g,"\n"),Date.now());
}
