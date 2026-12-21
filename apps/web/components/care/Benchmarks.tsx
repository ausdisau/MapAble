"use client";

import { useRef, useState } from "react";
import { districts } from "@/lib/social/districts";
import { accessKeys,aggregate,blankHome,community,evaluateHome,type Home } from "@/lib/social/benchmarks";
import { criteria,labels,type Evidence,type Priorities } from "@/lib/social/liveability";
import { mapablePublicCardClass, mapablePublicSecondaryButtonClass as button } from "@/lib/marketing/public-page-styles";

const input="block w-full min-h-11 rounded-lg border border-slate-400 bg-white px-2";
function span(low:number|null,high:number|null) {
  if(low===null || high===null) return "Unscored";
  return (low===high?Math.round(low):Math.floor(low)+"–"+Math.ceil(high))+" / 100";
}

export function Benchmarks({priorities,context,requireCare,shift}:{
  priorities:Priorities; context:string; requireCare:boolean; shift:string;
}) {
  const seq=useRef(1);
  const [homes,setHomes]=useState<Home[]>(()=>[blankHome(1,districts[0].id,context)]);
  const [selected,select]=useState(1);
  const [regional,scope]=useState(false);
  const rows=homes.map(h=>evaluateHome(h,priorities,context,requireCare));
  const current=rows.find(r=>r.home.id===selected) ?? rows[0];
  const {home,facts,result}=current;
  const comparison=community(home.council,regional);
  if(!comparison) return null;
  const {area,metrics,peers}=comparison;
  const cohort=rows.filter(r=>peers.some(a=>a.id===r.home.council));
  const stats=aggregate(cohort);
  function replace(patch:Partial<Home>) {
    setHomes(homes.map(h=>h.id===home.id?{...h,...patch}:h));
  }
  function add(reset=false) {
    const next=blankHome(++seq.current,home.council,context);
    setHomes(reset?[next]:[...homes,next]);
    select(next.id);
  }
  return <section className={mapablePublicCardClass+" space-y-4"}>
    <h2 className="text-2xl">Compare homes and communities</h2>
    <p>Choose the council for each example home. Use fictional details only. Entries stay in this page until cleared or reloaded. The example map and public statistics never fill in property evidence.</p>
    <div className="flex flex-wrap gap-2">
      {homes.map(h=><button key={h.id} className={button} aria-pressed={h.id===home.id}
        onClick={()=>select(h.id)}>Home {h.id}{h.id===home.id?" · selected":""}</button>)}
      <button className={button} disabled={homes.length>=12} onClick={()=>add()}>Add home</button>
      {homes.length>1 && <button className={button} onClick={()=>{
        const rest=homes.filter(h=>h.id!==home.id);
        setHomes(rest); select(rest[0].id);
      }}>Remove selected home</button>}
    </div>
    <div className="grid gap-3 md:grid-cols-2">
      <label>Council for Home {home.id}
        <select className={input} value={home.council} onChange={e=>{if((!home.rent && criteria.every(k=>home.facts[k]==="Unknown")) || window.confirm("Change council and clear this home’s checks?")) replace(blankHome(home.id,e.target.value,context));}}>
          {districts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        Changing council resets this home's evidence.
      </label>
      <label>Benchmark group
        <select className={input} value={regional?"region":"all"} onChange={e=>scope(e.target.value==="region")}>
          <option value="all">All ten councils</option>
          <option value="region">{area.region} catchment</option>
        </select>
      </label>
    </div>
    <h3 className="text-xl font-bold">{area.name} · ABS Census 2021</h3>
    <p>Each council counts once, including the selected council. These measures describe local conditions. Higher values do not always mean better access.</p>
    <ul className="grid gap-3 md:grid-cols-2">
      {metrics.map(({label,value,baseline,n},i)=>{
        const unit=(v:number)=>i===5?"$"+v:v+"%";
        return <li className="rounded-xl bg-mapable-surface p-3" key={label}>
          <strong>{label}</strong><br/>{unit(value)} · {n} council median {baseline===null?"unknown":unit(Number(baseline.toFixed(2)))}
        </li>;
      })}
    </ul>
    <a className="inline-block underline" href={"https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA"+area.id}>ABS QuickStats for {area.name}</a>
    <h3 className="text-xl font-bold">Home {home.id} · {shift}</h3>
    <p>Use your current priorities. Stop radius {priorities.radius} m · commute limit {priorities.minutes} min · rent limit A&#36;{priorities.rent} per week. Recheck travel and shift evidence after changing the schedule or limits.</p>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <label>Weekly rent (whole A$, optional)
        <input className={input} inputMode="numeric" autoComplete="off" value={home.rent} maxLength={5}
          onChange={e=>{if(/^\d{0,5}$/.test(e.target.value)) replace({rent:e.target.value});}}/>
      </label>
      {criteria.filter(k=>k!=="rent").map(k=><label key={k}>{labels[k]}
        <select className={input} value={facts[k]} onChange={e=>replace({context,facts:{...facts,[k]:e.target.value as Evidence}})}>
          {["Unknown","Met","Unmet"].map(v=><option key={v}>{v}</option>)}
        </select>
      </label>)}
    </div>
    <p role="status">Home {home.id} · {result.status} · {span(result.range?.low??null,result.range?.high??null)} · {current.met} of 5 access checks met, {current.missing} unknown</p>
    {result.failed.length>0 && <p>Essential conflicts — {result.failed.map(k=>labels[k]).join(", ")}</p>}
    {result.missing.length>0 && <p>Verify before scoring — {result.missing.map(k=>labels[k]).join(", ")}</p>}
    <h3 className="text-xl font-bold">Your comparison group · {cohort.length} homes</h3>
    <p>Access checks — {accessKeys.map(k=>labels[k]).join(", ")}. These are self-reported features, not an accessibility certification.</p>
    <p>{stats.confirmed} met · {stats.total-stats.confirmed-stats.unknown} unmet · {stats.unknown} unknown.
      {" "}Median liveability match for {stats.scored} scored homes — {stats.scored<2?"requires two scored homes":span(stats.low,stats.high)}.
      {" "}Ranges show uncertainty in optional checks. Unscored homes remain visible.</p>
    <ul>{cohort.map(r=><li key={r.home.id} className="border-t py-2">
      <button className={button} onClick={()=>select(r.home.id)}>Review Home {r.home.id}</button>
      {" "}{districts.find(a=>a.id===r.home.council)?.name} · {r.met}/5 met · {r.missing} unknown · {r.result.status} · {span(r.result.range?.low??null,r.result.range?.high??null)}
    </li>)}</ul>
    <details>
      <summary className="min-h-11 cursor-pointer font-bold">Group your homes by council</summary>
      {peers.map(peer=>{
        const group=cohort.filter(r=>r.home.council===peer.id);
        if(!group.length) return null;
        const a=aggregate(group);
        return <p className="border-t py-2" key={peer.id}><strong>{peer.name} · {group.length} homes</strong>
          {" "}· {a.confirmed}/{a.total} access checks met · {a.unknown} unknown · {a.scored} scored
          {" "}· Median {a.scored>=2?span(a.low,a.high):"requires two scored homes"}</p>;
      })}
    </details>
    <p>Only homes you entered contribute to this group. It does not represent the local market.</p>
    <button className={button} onClick={()=>{if(window.confirm("Clear all home examples?")) add(true);}}>Clear all home examples</button>
  </section>;
}
