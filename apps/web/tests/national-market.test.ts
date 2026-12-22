import {expect,test} from "vitest";
import {directory,summary,exportAreas,exportSda,lookup,cohort,fields,domains,definitions,type Key} from "../lib/market/national";
import {sda} from "../lib/market/sda";
import {shapes} from "../lib/market/outlines";

const sum=(key:Key)=>directory.reduce((n,a)=>{
  const v=a.values[key];
  return n+(typeof v==="number"?v:0);
},0);
test("national register and geometry agree on all 548 geographic IDs",()=>{
  expect(directory).toHaveLength(548);
  expect(lookup.size).toBe(548);
  expect(new Set(shapes.map(s=>s[0]))).toEqual(new Set(lookup.keys()));
  expect(shapes.length).toBe(548);
  expect(directory.every(a=>/^[1-9]\d{4}$/.test(a.id)&&!/(9499|9799)$/.test(a.id))).toBe(true);
  expect(sum("population")).toBe(27613654);
});
test("no split or changed historical geography allocation",()=>{
  for(const id of ["71500","71700","72800","79399"]){
    expect(lookup.get(id)?.values.need).toBeNull();
    expect(lookup.get(id)?.values.participants).toBeNull();
  }
  expect(lookup.get("24700")?.censusId).toBe("25250");
  expect(summary(directory,"need").n).toBe(544);
});
test("participants keep small cells and provider geography",()=>{
  expect(summary(directory,"participants").n).toBe(498);
  expect(directory.filter(a=>a.values.participants==="<11")).toHaveLength(33);
  expect(directory.filter(a=>a.providers!==null)).toHaveLength(528);
  expect(lookup.get("16700")?.values.participants).toBe(2652);
  expect(lookup.get("16700")?.district).toBe("North Sydney");
  expect(lookup.get("16700")?.providers).toBe(868);
});
test("scheduled stops partition into three flags and empty areas are not zero",()=>{
  expect(summary(directory,"stops").n).toBe(423);
  expect([sum("stops"),sum("yes"),sum("no"),sum("unknown")]).toEqual([109991,2682,1475,105834]);
  for(const {values:v} of directory){
    if(v.stops===null) expect([v.yes,v.no,v.unknown]).toEqual([null,null,null]);
    else expect(v.yes!+v.no!+v.unknown!).toBe(v.stops);
  }
});
test("source totals and explicit missing cases",()=>{
  expect(summary(directory,"employers").n).toBe(541);
  expect(summary(directory,"approvals").n).toBe(547);
  expect(sum("approvals")).toBe(72468);
  expect(lookup.get("99399")?.values.approvalsRate).toBeNull();
  expect(lookup.get("16700")?.values.approvalsRate).toBeCloseTo(353000/141693);
  expect(sum("sites")).toBe(431);
  expect(sum("hospitals")).toBe(693);
});
test("SDA regions stay separate, totals are independently reproducible",()=>{
  expect(new Set(sda.map(r=>r[0]+r[1])).size).toBe(330);
  expect([2,3,4].map(k=>sda.reduce((n,r)=>n+Number(r[k]??0),0))).toEqual([16896,8688,14537]);
  expect(sda).toContainEqual(["NSW","Ryde - Hunters Hill",229,58,147]);
  expect(sda.filter(r=>r.includes(null))).toHaveLength(30);
});
test("group size guard and domain coverage",()=>{
  expect(summary(cohort(lookup.get("89399")!,"Jurisdiction"),"need").median).toBeNull();
  expect(domains).toHaveLength(5);
  expect(new Set(domains.flatMap(d=>fields[d]))).toEqual(new Set(Object.keys(definitions)));
  for(const a of directory) for(const v of Object.values(a.values)){
    if(v!==null && v!=="<11" && (!Number.isFinite(v)||v<0)) throw new Error(a.id);
  }
});
test("CSV files preserve suppression and do not repeat district totals",()=>{
  const output=exportAreas(directory);
  expect(output.split("\r\n")).toHaveLength(549);
  expect(output).toContain('"<11"');
  expect(output.split("\r\n")[0]).not.toContain("active providers");
  expect(exportSda().split("\r\n")).toHaveLength(331);
});
