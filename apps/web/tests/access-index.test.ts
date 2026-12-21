import { describe,expect,it } from "vitest";
import { blankHome,evaluateHome } from "@/lib/social/benchmarks";
import { defaults,type Evidence } from "@/lib/social/liveability";
import { boundsFor,indexFor,councilIndex } from "@/lib/social/access-index";
import { districts } from "@/lib/social/districts";

describe("three independent indices",()=>{
  it("preserves unknowns for all 243 combinations of five checks",()=>{
    const options:Evidence[]=["Met","Unmet","Unknown"];
    for(let i=0;i<243;i++){
      const list=Array.from({length:5},(_,j)=>options[Math.floor(i/3**j)%3]);
      const s=boundsFor(list);
      expect(s.met+s.unmet+s.unknown).toBe(5);
      expect(s.low).toBe(s.unknown===5?null:s.met*20);
      expect(s.high).toBe(s.unknown===5?null:100-s.unmet*20);
    }
  });
  it("isolates every LGA and keeps empty areas unknown",()=>{
    const rows=districts.map((a,i)=>{
      const h=blankHome(i,a.id,"a");
      h.facts.entry="Met";
      h.facts.shift="Met";
      return evaluateHome(h,defaults,"a",false);
    });
    expect(councilIndex(rows).length).toBe(10);
    councilIndex(rows).forEach((item,i)=>{
      expect(item.group.length).toBe(1);
      expect(item.group[0].home.id).toBe(i);
      expect(item.index.community.low).toBe(20);
      expect(item.index.property.high).toBe(100);
    });
    expect(councilIndex([])[0].index.community.low).toBeNull();
  });
  it("keeps physical essentials binding even with full community access",()=>{
    const h=blankHome(1,"16700","a");
    h.facts={...h.facts,shift:"Met",stop:"Met",hours:"Met",route:"Met",community:"Met",entry:"Met"};
    const row=evaluateHome(h,defaults,"a",false,["doors"]);
    expect(indexFor([row]).community.low).toBe(100);
    expect(row.result.range).toBeNull();
    h.physical={doors:"Unmet"};
    expect(evaluateHome(h,defaults,"a",false,["doors"]).result.status).toBe("Essential conflict");
    h.physical={doors:"Met"};
    const ok=evaluateHome(h,defaults,"a",false,["doors"]);
    expect(indexFor([ok]).personal.scored).toBe(1);
    expect(indexFor([ok]).property.low).toBe(40);
    expect(indexFor([evaluateHome(h,defaults,"b",false)]).property.low).toBe(40);
  });
});
