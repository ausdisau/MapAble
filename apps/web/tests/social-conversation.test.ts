import { describe, expect, it } from "vitest";
import { initial, windows } from "@/lib/care/shift-preview";
import { defaults } from "@/lib/social/liveability";
import { intentSchema, unchanged } from "@/lib/social/search-intent";
import { propose, localTurn } from "@/lib/social/search-plan";

const state = {filter:initial,priorities:defaults,day:0,time:0};

describe("liveability conversation",()=>{
  it("previews four domains without mutating the applied state",()=>{
    const turn = localTurn(initial,"Monday morning personal care, step-free home, rent 600, radius 500, minutes 45")!;
    const next = propose(state,turn)!;
    expect(next.time).toBe(1);
    expect(next.priorities.rent).toBe(600);
    expect(next.priorities.essential).toEqual(["shift","entry","rent","commute","stop"]);
    expect(defaults.rent).toBe(500);
    expect(defaults.essential).toEqual(["shift","entry"]);
  });
  it("retains existing requirements and limits on follow-up",()=>{
    const first = propose(state,localTurn(initial,"Weekend morning in Demo East with AAC")!)!;
    const next = propose(first,localTurn(first.filter,"Also require remote work")!)!;
    expect(next.day).toBe(5);
    expect(next.filter.required).toEqual(["AAC"]);
    expect(next.filter.area).toBe("Demo East");
    expect(next.priorities.essential).toEqual(["shift","entry","remote"]);
    expect(next.priorities.weights).toEqual(defaults.weights);
  });
  it("does not silently round or drop an unsupported numeric limit",()=>{
    expect(localTurn(initial,"morning rent 523")).toBeNull();
    expect(localTurn(initial,"remote under 33 minutes")).toBeNull();
    expect(localTurn(initial,"no remote")).toBeNull();
  });
  it("preserves the day across time changes and refuses conflicting dates",()=>{
    expect(propose(state,{...unchanged,day:"Monday",week:"Weekend"})).toBeNull();
    expect(propose(state,{...unchanged,action:"clarify"})).toBeNull();
    const next = propose({...state,day:6},{...unchanged,period:windows[4]})!;
    expect(next.day).toBe(6);
    expect(next.time).toBe(4);
  });
  it("rejects unknown keys and unsupported model values",()=>{
    expect(intentSchema.safeParse(unchanged).success).toBe(true);
    for(const patch of [{book:true},{action:"apply"},{rent:"523"},{addNeeds:["unverified"]},{area:"Actual address"}]){
      expect(intentSchema.safeParse({...unchanged,...patch}).success).toBe(false);
    }
  });
});
