import {describe,it,expect} from "vitest";
import {empty,keywords,matching,validated} from "@/lib/social/keyword-search";
import {councilIndex} from "@/lib/social/access-index";
import {blankHome,evaluateHome} from "@/lib/social/benchmarks";
import {defaults} from "@/lib/social/liveability";
import {districts} from "@/lib/social/districts";

const first=blankHome(1,"16700","week");
first.facts.entry="Met";
first.rent="600";
const second=blankHome(2,"16700","week");
second.facts.bath="Met";
second.rent="420";
const groups=councilIndex([first,second].map(h=>evaluateHome(h,defaults,"week",false)));
const run=(s:string)=>matching(keywords(s)!,groups);

describe("Observatory chips",()=>{
  it("matches all ten councils and aliases",()=>{
    for(const a of districts) expect(run(a.name).areas.map(r=>r.id)).toEqual([a.id]);
    expect(run("Macquarie Park").areas[0].id).toBe("16700");
    expect(run("Ryde or Canada Bay").areas).toHaveLength(2);
  });
  it("keeps historical median rent distinct from entered home rent",()=>{
    expect(run("Western Sydney median rent under $500").areas).toHaveLength(3);
    expect(run("step-free homes under $600").found).toHaveLength(0);
    expect(run("step-free homes up to $600").found[0].home.id).toBe(1);
    expect(run("homes under $500").found[0].home.id).toBe(2);
  });
  it("requires the same property and positive evidence",()=>{
    expect(run("Ryde step-free and roll-in shower").areas).toHaveLength(0);
    expect(run("Ryde wide doors").areas).toHaveLength(0);
    expect(run("Ryde step-free").entries[0].index.homes).toBe(1);
    expect(matching(empty,groups).areas).toHaveLength(10);
  });
  it("rejects unsafe or ambiguous inputs",()=>{
    expect(keywords("not in Ryde")).toBeNull();
    expect(keywords("Ryde 3 bedrooms $500")).toBeNull();
    for(const extra of [{maximum:-1},{councils:["Fake"]},{book:true},{must:["buy"]},{action:"clarify"}])
      expect(validated({...empty,...extra})).toBeNull();
  });
});
