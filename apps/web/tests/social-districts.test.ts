import { describe,expect,it } from "vitest";
import { districts,district,metrics } from "@/lib/social/districts";
import { participants } from "@/lib/social/public-evidence";

describe("district comparisons",()=>{
  it("covers ten distinct councils and stops",()=>{
    expect(new Set(districts.map(a=>a.id)).size).toBe(10);
    expect(new Set(districts.map(a=>a.stop)).size).toBe(10);
    expect(districts.reduce((n,a)=>n+a.need,0)).toBe(96043);
    expect(district("16700")?.name).toBe("Ryde");
    expect(district("10101201")).toBe(undefined);
    for(const a of districts) {
      expect(/^\d{5,12}$/.test(a.stop)).toBe(true);
      for(const key of Object.values(metrics).flat()) expect(Number.isSafeInteger(a[key])).toBe(true);
      expect(a.pressure<=a.rented).toBe(true);
    }
  });
  it("matches exact NSW council names, including hyphens",()=>{
    const head="State,LGA,Participants\n";
    const csv=head+districts.map((a,i)=>"NSW,"+a.name+" (C),"+(i+1)).join("\n");
    districts.forEach((a,i)=>expect(participants(csv,a.name)).toBe(i+1));
    expect(participants(head+"NSW,North Sydney,15","Sydney")).toBeNull();
    expect(participants(head+"NSW,Sydney,15\nNSW,Sydney (C),16","Sydney")).toBeNull();
    expect(participants(head+"NSW,Inner West,<11","Inner West")).toBeNull();
  });
});
