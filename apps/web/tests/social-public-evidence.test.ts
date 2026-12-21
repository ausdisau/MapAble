import { describe,expect,it } from "vitest";
import { census, participants, nextDeparture, release } from "@/lib/social/public-evidence";

describe("public evidence boundaries",()=>{
  it("reads the local Census column",()=>{
    expect(census("Ryde 2021 Median weekly rent (b) $420 <tr><th>Worked part-time</th><td>1,240</td><td>32</td></tr>")).toEqual({rent:420,partTime:1240});
    expect(census("service unavailable")).toBeNull();
  });
  it("requires the pinned release",()=>{
    expect(release("Participants by Local Government Areas 30 September 2026 /media/4237/download")).toBe(true);
    expect(release("Participants by Local Government Areas 30 June 2026 /media/4237/download")).toBe(false);
  });
  it("never adds duplicate rows or treats suppression as zero",()=>{
    const head="State,LGA,Participants\n";
    const row='NSW,Ryde (C),"1,234"';
    expect(participants(head+row)).toBe(1234);
    expect(participants(head+row+"\n"+row)).toBeNull();
    expect(participants(head+"NSW,Ryde,<11")).toBeNull();
    expect(participants(head+"VIC,Ryde,50")).toBeNull();
  });
  it("excludes cancelled and past events and preserves estimates",()=>{
    const now=Date.parse("2026-01-01T12:00:00Z");
    const stamp=new Date(now+50000).toISOString();
    expect(nextDeparture({stopEvents:[{departureTimeEstimated:stamp,cancelled:true},
      {departureTimePlanned:new Date(now-1).toISOString()}]},now)).toBeNull();
    expect(nextDeparture({stopEvents:[{departureTimeEstimated:stamp}]},now)).toEqual({at:now+50000,estimated:true});
  });
});
