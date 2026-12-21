"use client";

import { useContext,useEffect,useState } from "react";
import { CouncilContext } from "./IndexCards";
import { height,outlines } from "@/lib/social/boundaries";
import { factors,inspected,prioritise,signals,weights } from "@/lib/social/observatory";
import type { Verified } from "@/lib/social/verified-assessments";

const layers={
  priority:"Investment review priority",need:"People needing core assistance",
  transport:"Dwellings without vehicles (%)",housing:"Rent above 30% of income (%)",
  verified:"Verified property checks",community:"Your community examples",
  property:"Your property examples",personal:"Your personal matches",
};
type Layer=keyof typeof layers;
const actions={
  need:"Audit step-free access to care hubs and accessible pickup points.",
  transport:"Inspect paths, crossings and boarding access to the reference station.",
  housing:"Investigate accessible rental retrofits with tenants and housing providers.",
};
const shades=["#d0f0eb","#83cdc3","#389f9f","#106879","#123651"];
const field="min-h-11 max-w-full rounded-xl border border-slate-400 bg-white p-2";

export function Observatory({verified,matches}:{verified:Verified|null;matches:string[]}) {
  const context=useContext(CouncilContext);
  const [layer,setLayer]=useState<Layer>("priority");
  const [w,adjust]=useState(weights);
  const [chosen,select]=useState("16700");
  const id=matches.includes(chosen)?chosen:matches[0];
  const [now,clock]=useState(0);
  useEffect(()=>{
    const tick=()=>clock(Date.now());
    tick();
    const timer=setInterval(tick,15000);
    return ()=>clearInterval(timer);
  },[]);
  const feed=verified && now>=verified.issued && now<verified.expires?verified:null;
  const order=prioritise(w).filter(r=>matches.includes(r.area.id));
  const rows=signals.filter(s=>matches.includes(s.area.id)).map(s=>{
    const code=s.area.id;
    const index=context?.entries.find(e=>e.area.id===code)?.index;
    const priority=order.find(r=>r.area.id===code);
    const result=layer==="verified"?inspected(feed?.areas[code]):
      layer==="community" || layer==="property"?index?.[layer]:
      layer==="personal"?index?.personal:null;
    const value=layer==="priority"?priority?.score??null:
      layer==="need"||layer==="housing"||layer==="transport"?s[layer]:result?.low??null;
    const high=result?.high??value;
    const label=value===null?"Unknown":high!==null && high!==value ?
      Math.floor(value)+"–"+Math.ceil(high):value.toLocaleString("en-AU",{maximumFractionDigits:1});
    return {...s,priority,value,label};
  });
  const known=rows.flatMap(r=>r.value===null?[]:[r.value]);
  const min=Math.min(...known),max=Math.max(...known);
  function colour(v:number|null){
    return v===null?"#d6dbe1":shades[max===min?2:Math.min(4,Math.floor(5*(v-min)/(max-min)))];
  }
  const current=rows.find(r=>r.area.id===id)!;
  const lead=current.priority?.parts.slice().sort((a,b)=>b.points-a.points)[0];
  const group=feed?.areas[id];
  return <section aria-label="Accessibility and Liveability Observatory" className="space-y-4 rounded-xl border border-slate-300 p-4">
    <h2 className="text-2xl font-bold">Accessibility and Liveability Observatory</h2>
    <label className="block font-bold">Heat map layer
      <select className={field+" ml-2"} value={layer} onChange={e=>setLayer(e.target.value as Layer)}>
        {(Object.keys(layers) as Layer[]).map(k=><option key={k} value={k}>{layers[k]}</option>)}
      </select>
    </label>
    <p>Dark shading indicates higher values on this layer. Ranges use their lower bound for shading. Grey means unknown. Outlines show excluded areas. Sample scores describe entered examples only.</p>
    <div className="grid items-center gap-4 lg:grid-cols-2">
      <div>
        <svg viewBox={"-12 -12 824 "+(height+24)} className="mx-auto block max-h-[510px] w-full" aria-hidden="true">
          {signals.filter(s=>!matches.includes(s.area.id)).map(s=><path key={s.area.id} d={outlines[s.area.id]} fill="#fafafa" stroke="#94a3b8"/>)}
          {rows.map(({area,value})=><path key={area.id} d={outlines[area.id]} fillRule="evenodd"
            fill={colour(value)} stroke="white" strokeWidth="3" style={{cursor:"pointer"}}
            onClick={()=>select(area.id)}/>)}
          <path d={outlines[id]} fill="none" stroke="#a83a00" strokeWidth="7" pointerEvents="none"/>
        </svg>
        <div className="flex items-center justify-center gap-1">
          {known.length>0?<>{min.toFixed(1)}{shades.map(s=><span key={s} aria-hidden="true" style={{background:s}} className="h-4 w-7"/>)}{max.toFixed(1)}</>:"No comparable observations"}
        </div>
      </div>
      <div className="space-y-1">
        <p className="font-semibold">{layers[layer]} · {known.length}/{rows.length} areas</p>
        {rows.map(({area,value,label})=><button key={area.id} aria-pressed={id===area.id}
          className={"flex min-h-11 w-full items-center gap-2 rounded-lg border p-2 text-left "+(area.id===id?"border-orange-800 font-bold":"border-slate-200")}
          onClick={()=>select(area.id)}>
          <span className="h-4 w-4 shrink-0" style={{background:colour(value)}}/>{area.name}
          <span className="ml-auto tabular-nums">{label}</span>
        </button>)}
      </div>
    </div>
    <p className="text-sm"><a className="underline" href="https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/LGA/MapServer/1">ABS 2021 LGA boundaries</a> · simplified for display · © Commonwealth of Australia · CC BY 4.0</p>
    <div className="rounded-xl bg-mapable-surface p-4" role="status">
      <h3 className="text-xl font-bold">{current.area.name} · {layers[layer]} · {current.label}</h3>
      <p>{current.need.toLocaleString("en-AU")} people needing assistance · {current.transport}% without vehicles · {current.housing}% of renter households above the 30% threshold.</p>
      {group && feed ? <p>Signed inspection sample · {group.homes} homes · {group.met} checks met, {group.unmet} unmet, {group.unknown} unknown. {group.unmet>0?"Review documented barriers with residents before costing works.":"No documented failures in this batch."} {group.unknown>0?"Inspect missing features before scoping works.":""} Batch valid until {new Date(feed.expires).toISOString()}.</p>:
        <p>No publishable verified sample. A current authorised review and at least five distinct homes are required.</p>}
      {lead && lead.points>0 && current.priority && <><p className="font-bold">First review · {actions[lead.key]}</p>
        <p>Priority {current.priority.score.toFixed(1)}/100 · {current.priority.parts.map(p=>p.key+" +"+p.points.toFixed(1)).join(" · ")}</p></>}
    </div>
    <fieldset>
      <legend className="text-lg font-bold">Infrastructure investigation priorities</legend>
      <p>Adjust the relative importance of each 2021 Census signal. Scores compare ranks across ten councils. The strongest contribution suggests a first investigation. The default 40/30/30 split is illustrative. Check current conditions, costs and community preferences before funding.</p>
      <div className="my-3 grid gap-3 md:grid-cols-3">
        {factors.map(k=><label key={k}>{layers[k]}
          <select className={field+" block w-full"} value={w[k]} onChange={e=>adjust({...w,[k]:Number(e.target.value)})}>
            {Array.from({length:11},(_,i)=><option key={i} value={i*10}>{i*10}</option>)}
          </select>
        </label>)}
      </div>
      <button className={field} onClick={()=>adjust(weights)}>Restore weights</button>
      <p role="status">{order.length?"Review first · "+order.slice(0,3).map(r=>r.area.name+" "+r.score.toFixed(1)).join(" · "):"Select a positive weight to prioritise."}</p>
      <details><summary className="min-h-11 cursor-pointer py-2">All investigations in priority order</summary>
        <ol>{order.map(r=><li key={r.area.id}><button className="min-h-11 underline" onClick={()=>select(r.area.id)}>{r.area.name} · {r.score.toFixed(1)}</button></li>)}</ol>
      </details>
    </fieldset>
  </section>;
}
