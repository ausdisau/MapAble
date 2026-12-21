import { describe, expect, it } from "vitest";

import { initial, needs, services } from "@/lib/care/shift-preview";
import { compareSites, sampleTransit } from "@/lib/care/shift-overlay";
import { MockGtfsAdapter } from "@/lib/transport/public-transit/gtfs-adapter";
import { assess, criteria, defaults, type Priorities } from "@/lib/social/liveability";
import { sampleOpportunities } from "@/lib/social/sample-opportunities";
import { compareAreas } from "@/lib/social/compare-areas";

const employmentOnly:Priorities = {
  ...defaults, essential:[],
  weights:{housing:0,care:0,transport:0,employment:10,affordability:0,community:0},
};

async function fixtures() {
  return compareSites(initial,0,0,await sampleTransit(new MockGtfsAdapter()),500);
}

describe("participant-controlled liveability", () => {
  it("never scores a default scenario with missing or conflicting essentials", async () => {
    const feed = await sampleTransit(new MockGtfsAdapter());
    for (let day=0; day<7; day++) for (let time=0; time<5; time++) {
      for (const service of services) for (let mask=0; mask<2**needs.length; mask++) {
        const required = needs.filter((_,i)=>Boolean(mask & (1<<i)));
        const rows = compareSites({...initial,service,required},day,time,feed,defaults.radius);
        for (const row of compareAreas(rows,sampleOpportunities,defaults,required.length>0)) {
          const {range} = row.result;
          const allowed = row.slot.state==="Reported" && row.entry==="Step-free";
          expect(Boolean(range)).toBe(allowed);
          if (range) expect(range.low>=0 && range.low<=range.high && range.high<=100).toBe(true);
        }
      }
    }
  });
  it("matches jobs by area even when results change order", async () => {
    const rows = compareAreas((await fixtures()).reverse(),sampleOpportunities,employmentOnly,false);
    expect(rows[0].job?.title).toBe("Office assistant");
    expect(rows[0].result.range).toEqual({low:0,high:0});
    expect(rows[1].result.range).toEqual({low:50,high:100});
    expect(rows[2].result.range).toEqual({low:75,high:75});
  });
  it("enforces every essential even with zero weight", async () => {
    const {facts} = compareAreas(await fixtures(),sampleOpportunities,defaults,false)[0];
    for (const key of criteria) {
      const p = {...employmentOnly,essential:[key]};
      expect(assess({...facts,[key]:"Unmet"},p).status).toBe("Essential conflict");
      expect(assess({...facts,[key]:"Unknown"},p).range).toBeNull();
    }
    expect(assess({...facts,shift:"Unknown"},employmentOnly,true).status).toBe("Verify essentials");
  });
  it("keeps missing opportunities distinct from failed requirements", async () => {
    const [row] = compareAreas(await fixtures(),{},employmentOnly,false);
    expect(row.result.range).toEqual({low:0,high:100});
    expect(row.facts.rent).toBe("Unmet");
    expect(row.facts.workplace).toBe("Unknown");
  });
  it("works at inclusive limits and rejects unusable weights", async () => {
    const [row] = compareAreas(await fixtures(),sampleOpportunities,{...defaults,rent:560,minutes:35},false);
    expect(row.facts.rent).toBe("Met");
    expect(row.facts.commute).toBe("Met");
    for (const employment of [0,-1,101,NaN]) {
      expect(assess(row.facts,{...employmentOnly,weights:{...employmentOnly.weights,employment}}).range).toBeNull();
    }
  });
});
