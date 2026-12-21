"use client";

import { createContext, useContext } from "react";
import { councilIndex, type IndexResult } from "@/lib/social/access-index";
import type { District } from "@/lib/social/districts";

export const CouncilContext=createContext<{
  entries:ReturnType<typeof councilIndex>;
  open:(area:District,homeId?:number)=>void;
  ai?:boolean;
  full:boolean;
} | null>(null);

function match(low:number|null,high:number|null) {
  if(low===null || high===null) return "Unknown";
  return (low===high?Math.round(low):Math.floor(low)+"–"+Math.ceil(high))+" / 100";
}

export function IndexCards({index}:{index:IndexResult}) {
  const p=index.personal;
  return <dl className="mt-3 space-y-3 rounded-xl bg-mapable-surface p-3">
    {([["Community accessibility",index.community],["Property accessibility",index.property]] as const).map(([title,s])=>
      <div key={title}>
        <dt className="font-bold">{title}</dt>
        <dd>{match(s.low,s.high)} · {s.met} met · {s.unmet} unmet · {s.unknown} unknown</dd>
        {s.total>0 && <dd className="mt-1 flex h-2 overflow-hidden rounded-full" aria-hidden="true">
          <span className="bg-emerald-700" style={{width:s.met*100/s.total+"%"}}/>
          <span className="bg-rose-700" style={{width:s.unmet*100/s.total+"%"}}/>
          <span className="bg-slate-300" style={{width:s.unknown*100/s.total+"%"}}/>
        </dd>}
      </div>)}
    <div>
      <dt className="font-bold">Personal liveability</dt>
      <dd>{p.scored===0?"Unscored":(p.scored===1?"Individual match ":"Median match ")+match(p.low,p.high)}
        {" · "}{p.scored} of {index.homes} scored</dd>
    </div>
  </dl>;
}

export function DistrictIndex({area}:{area:District}) {
  const ctx=useContext(CouncilContext);
  const entry=ctx?.entries.find(e=>e.area.id===area.id);
  if(!entry || !ctx) return null;
  const exists=entry.group.length>0;
  return <div className="mt-3 border-t pt-3">
    <p className="font-bold">Your index · {entry.group.length} examples</p>
    {exists ? <IndexCards index={entry.index}/> : <p>No home evidence entered for this council.</p>}
    <button className="my-2 min-h-11 rounded-xl border px-3 font-bold" disabled={!exists && ctx.full}
      onClick={()=>ctx.open(area)}>{exists?"Review":"Add"} example · {area.name}</button>
    <p className="text-sm"><a className="underline" href={"https://transportnsw.info/stop?q="+area.stop}>{area.station} Station</a>
      {" "}· Lift, accessible toilet, hearing loop, tactile surfaces and ramp assistance listed. Check access conditions and disruptions.</p>
  </div>;
}
