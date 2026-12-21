import { test, expect } from "vitest";
import { areas, pilot, benchmark, csv, comparePair, display, quantile } from "../lib/social/area-benchmarks";
import { districts } from "../lib/social/districts";

test("only geographic Census rows, unique keys and valid totals",()=>{
  expect(areas).toHaveLength(547);
  expect(new Set(areas.map(a=>a.id)).size).toBe(547);
  for(const a of areas){
    expect(a.id).toMatch(/^[1-9]\d{4}$/);
    expect(a.id).not.toMatch(/(9499|9799)$/);
    expect(a.total).toBeGreaterThan(0);
    expect(a.need+a.unstated).toBeLessThanOrEqual(a.total);
    expect(a.name).not.toMatch(/^[=+@-]/);
  }
});
test("all ten linked areas match the existing G18 extract",()=>{
  expect(pilot).toHaveLength(10);
  for(const d of districts) expect(pilot.find(a=>a.id===d.id)?.need).toBe(d.need);
});
test("all residents denominator includes nonresponse",()=>{
  const report=benchmark("16700",0,"all");
  expect(report.area.value).toBeCloseTo(100*6086/129123);
  expect(benchmark("16700",1,"all").area.value).toBeCloseTo(100*5525/129123);
  expect(report.reference).toBeCloseTo(5.54139);
  expect(report.delta).toBeCloseTo(-0.828);
});
test("one geographic area has no state comparison and a real zero stays zero",()=>{
  const r=benchmark("89399",0,"state");
  expect(r.reference).toBeNull();
  expect(r.delta).toBeNull();
  expect(r.q1).toBeNull();
  expect(benchmark("71150",0,"all").area.value).toBe(0);
});
test("cohorts condition on jurisdiction and population",()=>{
  expect(benchmark("16700",0,"state").rows).toHaveLength(129);
  const r=benchmark("16700",0,"similar");
  expect(r.rows.every(a=>a.total>=r.area.total/2 && a.total<=2*r.area.total)).toBe(true);
});
test("differentiate published benchmarks from equally weighted medians",()=>{
  expect(benchmark("16700",6,"pilot").reference).toBe(33.25);
  expect(benchmark("16700",6,"aus").reference).toBe(32.2);
  expect(benchmark("16700",7,"nsw").delta).toBe(40);
  expect(benchmark("16700",6,"region").rows).toHaveLength(4);
  expect(display(3.4,6,true)).toBe("+3.40 pp");
  expect(display(-40,7,true)).toBe("−$40");
  expect(quantile([1,2,4,5],.25)).toBe(1.75);
});
test("reject unavailable combinations and preserve gaps",()=>{
  expect(()=>benchmark("15990",4,"pilot")).toThrow();
  expect(()=>benchmark("16700",6,"state")).toThrow();
  expect(()=>benchmark("16700",0,"nsw")).toThrow();
  expect(comparePair("16700","15990")[6].gap).toBeNull();
  expect(comparePair("16700","11520")[7].gap).toBe(-100);
});
test("export preserves complete comparison, vintage and attribution",()=>{
  const result=csv(benchmark("16700",0,"all"));
  expect(result.split("\r\n")).toHaveLength(548);
  expect(result).toContain("LGA2021");
  expect(result).toContain("CC BY 4.0");
});
