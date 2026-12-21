import {describe,it,expect} from "vitest";
import {blankHome,evaluateHome,type Home} from "@/lib/social/benchmarks";
import {defaults} from "@/lib/social/liveability";
import {fieldCount,reconcile,matches} from "@/lib/social/property-index";
import {batch,fromExample} from "@/lib/social/property-import";
import {councilIndex} from "@/lib/social/access-index";
import {matching,keywords} from "@/lib/social/keyword-search";

const evaluate=(h:Home,context="a")=>evaluateHome(h,defaults,context,false);
const item={key:"demo-1",council:"16700",entry:"Met" as const,weeklyRent:550};
const h=fromExample(item,1,"a");

describe("progressive property index",()=>{
  it("indexes partial homes and excludes empty forms",()=>{
    const index=reconcile(undefined,[evaluate(h),evaluate(blankHome(2,"16700","a"))]);
    expect(index.docs.size).toBe(1);
    expect(index.docs.get(1)?.unknown.length).toBe(fieldCount-2);
    expect(matches(index,1,550,["entry"])).toBe(true);
    expect(matches(index,1,550,["bath"])).toBe(false);
    expect(matches(index,1,549,[])).toBe(false);
  });
  it("reuses unchanged entries and removes stale matches without mutating prior snapshots",()=>{
    const a=reconcile(undefined,[evaluate(h)]);
    const b=reconcile(a,[evaluate(h)]);
    expect(b.docs.get(1)).toBe(a.docs.get(1));
    expect(b.postings.get("entry")).toBe(a.postings.get("entry"));
    const c=reconcile(b,[evaluate({...h,facts:{...h.facts,entry:"Unmet"}})]);
    expect(matches(c,1,null,["entry"])).toBe(false);
    expect(matches(a,1,null,["entry"])).toBe(true);
    expect(reconcile(c,[]).docs.size).toBe(0);
  });
  it("drops obsolete support evidence when the context changes",()=>{
    const s=fromExample(item,1,"a");
    s.facts.shift="Met";
    const start=reconcile(undefined,[evaluate(s)]);
    const end=reconcile(start,[evaluate(s,"b")]);
    expect(matches(end,1,null,["shift"])).toBe(false);
    expect(matches(end,1,null,["entry"])).toBe(true);
  });
  it("updates council postings and clears all matches for a removed property",()=>{
    const rows=[evaluate({...h,council:"11520"})];
    const index=reconcile(reconcile(undefined,[evaluate(h)]),rows);
    expect(matching(keywords("Ryde step-free")!,councilIndex(rows),index).found).toHaveLength(0);
    expect(matching(keywords("Canada Bay step-free")!,councilIndex(rows),index).found).toHaveLength(1);
    expect(reconcile(index,[]).postings.get("entry")?.size).toBe(0);
    expect(()=>reconcile(index,[...rows,...rows])).toThrow();
  });
  it("rejects duplicate keys, unknown fields, unsupported areas and false verification",()=>{
    const valid={format:"mapable-demo-v1",homes:[item]};
    expect(batch.safeParse(valid).success).toBe(true);
    for(const homes of [[item,item],[{...item,verified:true}],[{...item,address:"extra"}],
      [{...item,council:"99999"}],[{...item,weeklyRent:-1}],[{...item,entry:"yes"}]]){
      expect(batch.safeParse({...valid,homes}).success).toBe(false);
    }
  });
});
