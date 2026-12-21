import { describe,it,expect } from "vitest";
import { generateKeyPairSync,sign } from "node:crypto";
import { readAssessments } from "@/lib/social/verified-assessments";
import { inspected, prioritise, weights } from "@/lib/social/observatory";
import { outlines } from "@/lib/social/boundaries";
import { districts } from "@/lib/social/districts";

const now=Date.now();
const keys=generateKeyPairSync("ed25519");
const pem=keys.publicKey.export({format:"pem",type:"spki"}).toString();
const records=Array.from({length:5},(_,i)=>({
  property:String(i).repeat(32),evidence:String(i).repeat(64),council:"16700",reviewed:true,
  consent:"aggregate",inspected:now-200,expires:now+9000,entry:"met",bath:"unknown",
  doors:"unmet",toilet:"met",circulation:"met",
}));
function sample(rows=records,time=now,tamper=false) {
  const raw=JSON.stringify({purpose:"mapable-inspections-v1",issued:now-1,expires:now+1000,records:rows});
  const sig=sign(null,Buffer.from(raw),keys.privateKey).toString("base64");
  return readAssessments(raw+(tamper?" ":""),sig,pem,time);
}
describe("observatory",()=>{
  it("maps every district exactly once",()=>{
    expect(Object.keys(outlines).sort()).toEqual(districts.map(a=>a.id).sort());
    expect(new Set(Object.values(outlines)).size).toBe(10);
  });
  it("returns aggregate bounds only",()=>{
    const data=sample();
    expect(data?.areas).toEqual({"16700":{homes:5,met:15,unknown:5,unmet:5}});
    expect(inspected(data?.areas["16700"])).toEqual({low:60,high:80});
    expect(sample(records.slice(1))?.areas).toEqual({});
    expect(inspected()).toBeNull();
  });
  it("rejects bad evidence",()=>{
    expect(sample(records,now,true)).toBeNull();
    expect(sample(records,now+1000)).toBeNull();
    expect(sample([...records,records[0]])).toBeNull();
    for(const patch of [{reviewed:false},{consent:"none"},{expires:now-1},{inspected:now+5},
      {council:"00000"},{address:"extra"},{entry:"yes"},{evidence:records[1].evidence}]){
      expect(sample([{...records[0],...patch},...records.slice(1)])).toBeNull();
    }
  });
  it("supports ties, sensitivity and zero weights",()=>{
    expect(prioritise(weights)).toHaveLength(10);
    expect(prioritise({need:0,transport:0,housing:0})).toHaveLength(0);
    const list=prioritise({need:0,transport:0,housing:100});
    expect(list[0].area.id).toBe("11570");
    const tied=list.filter(r=>r.housing===31.1);
    expect(tied[0].score).toBe(tied[1].score);
    expect(prioritise({need:0,transport:100,housing:0})[0].area.id).toBe("17200");
  });
});
