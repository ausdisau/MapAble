import { describe, expect, it } from "vitest";
import { aggregate, blankHome, community, evaluateHome, median } from "@/lib/social/benchmarks";
import { defaults, type Priorities } from "@/lib/social/liveability";

describe("community and home benchmarks",()=>{
  it("uses the median of council values and includes the selected council",()=>{
    expect(median([])).toBeNull();
    expect(median([2,1,10,4])).toBe(3);
    expect(community("16700",false)?.metrics[4].baseline).toBe(33.25);
    expect(community("16700",true)?.peers.length).toBe(4);
    expect(community("10750",true)?.metrics[4].baseline).toBe(31.1);
    expect(community("unknown",true)).toBeNull();
  });
  it("keeps unknowns in the access denominator and out of scored samples when essential",()=>{
    const h=blankHome(1,"16700","a");
    const first=evaluateHome(h,defaults,"a",false);
    expect(first.result.range).toBeNull();
    expect(first.missing).toBe(5);
    h.facts.entry="Met";
    h.facts.shift="Met";
    h.facts.bath="Unmet";
    const second=evaluateHome(h,defaults,"a",false);
    const stats=aggregate([first,second]);
    expect(stats.total).toBe(10);
    expect(stats.unknown).toBe(8);
    expect(stats.scored).toBe(1);
    expect(stats.confirmed).toBe(1);
    expect(first.facts.entry).toBe("Unknown");
  });
  it("does not derive features from a council or reuse a changed shift",()=>{
    const h=blankHome(1,"16700","a");
    h.facts.shift="Met";
    h.facts.entry="Met";
    h.facts.stop="Met";
    h.rent="550";
    const p:Priorities={...defaults,essential:["entry"]};
    const row=evaluateHome(h,p,"b",true);
    expect(row.result.range).toBeNull();
    expect(row.facts.stop).toBe("Unknown");
    expect(row.facts.rent).toBe("Unmet");
    expect(row.facts.entry).toBe("Met");
    expect(evaluateHome({...h,council:"11570"},p,"b",true).facts).toEqual(row.facts);
  });
  it("aggregates lower and upper bounds separately",()=>{
    const p:Priorities={...defaults,essential:[],weights:{...defaults.weights,care:0,community:0,affordability:0,employment:0,transport:0}};
    const h=blankHome(1,"16700","a");
    const a=evaluateHome(h,p,"a",false);
    h.facts.entry="Met";
    h.facts.bath="Met";
    const b=evaluateHome(h,p,"a",false);
    expect(aggregate([a,b]).low).toBe(50);
    expect(aggregate([a,b]).high).toBe(100);
  });
});
