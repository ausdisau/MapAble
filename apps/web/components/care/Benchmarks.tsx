"use client";

import { fromExample } from "@/lib/social/property-import";
import { PropertyImport } from "./PropertyImport";
import { useRef, useState, type ReactNode } from "react";
import { CouncilContext, IndexCards } from "./IndexCards";
import { councilIndex,extraChecks,indexFor } from "@/lib/social/access-index";
import type { Physical } from "@/lib/social/benchmarks";
import { districts, type District } from "@/lib/social/districts";
import { blankHome,community,evaluateHome,type Home } from "@/lib/social/benchmarks";
import { criteria,labels,type Evidence,type Priorities } from "@/lib/social/liveability";
import { mapablePublicCardClass, mapablePublicSecondaryButtonClass as button } from "@/lib/marketing/public-page-styles";

const input="block w-full min-h-11 rounded-lg border border-slate-400 bg-white px-2";
function span(low:number|null,high:number|null) {
  if(low===null || high===null) return "Unscored";
  return (low===high?Math.round(low):Math.floor(low)+"–"+Math.ceil(high))+" / 100";
}

export function Benchmarks({priorities,context,requireCare,shift,dashboard,ai}:{
  priorities:Priorities; context:string; requireCare:boolean; shift:string; dashboard:ReactNode; ai?:boolean;
}) {
  const [generation,bump]=useState(0);
  const seq=useRef(1);
  const [homes,setHomes]=useState<Home[]>(()=>[blankHome(1,districts[0].id,context)]);
  const [selected,select]=useState(1);
  const [regional,scope]=useState(false);
  const [mandatory,setMandatory]=useState<Physical[]>([]);
  const editor=useRef<HTMLHeadingElement>(null);
  const rows=homes.map(h=>evaluateHome(h,priorities,context,requireCare,mandatory));
  const entries=councilIndex(rows);
  function open(target:District,homeId?:number) {
    const existing=homes.find(h=>h.council===target.id && (homeId===undefined || h.id===homeId));
    if(existing) select(existing.id);
    else if(homes.length<12) {
      const next=blankHome(++seq.current,target.id,context);
      setHomes([...homes,next]); select(next.id);
    }
    editor.current?.focus();
  }
  const current=rows.find(r=>r.home.id===selected) ?? rows[0];
  const {home,facts,result}=current;
  const comparison=community(home.council,regional);
  if(!comparison) return null;
  const {area,metrics,peers}=comparison;
  const cohort=rows.filter(r=>peers.some(a=>a.id===r.home.council));
  function replace(patch:Partial<Home>) {
    setHomes(homes.map(h=>h.id===home.id?{...h,...patch}:h));
  }
  function add(reset=false) {
    if(reset) bump(v=>v+1);
    const next=blankHome(++seq.current,home.council,context);
    setHomes(reset?[next]:[...homes,next]);
    select(next.id);
  }
  return <CouncilContext.Provider value={shift?{entries,open,ai,full:homes.length>=12}:null}>
    {dashboard}
    <section hidden={!shift} className={mapablePublicCardClass+" space-y-4"}>
    <h2 className="text-2xl" ref={editor} tabIndex={-1}>MapAble Accessibility and Liveability Index</h2>
    <PropertyImport key={generation} homes={homes} add={item=>{
      if(homes.length>=12 || homes.some(h=>h.sourceKey===item.key)) return;
      const start=homes.length===1 && !home.sourceKey && !home.rent && !home.physical &&
        criteria.every(k=>home.facts[k]==="Unknown");
      const next=fromExample(item,start?home.id:++seq.current,context);
      setHomes(start?[next]:[...homes,next]);select(next.id);
    }}/>
    <p>Community checks cover shift coverage, stop distance, service hours, route access and a nearby accessible venue. Property checks cover entry, shower, doorways, circulation and toilet access. Each check counts equally within its group. Personal liveability uses your weights and essentials.</p>
    <p>Ranges show the lowest and highest possible match if unknown checks fail or pass. A group with no known checks stays unknown. A high access score cannot override an essential conflict.</p>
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
        <select className={input} value={home.council} onChange={e=>{if((!home.rent && !home.physical && criteria.every(k=>home.facts[k]==="Unknown")) || window.confirm("Change council and clear this home’s checks?")) replace(blankHome(home.id,e.target.value,context));}}>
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
    <h3 className="text-xl font-bold">Home {home.id} {home.sourceKey} · {shift}</h3>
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
    <fieldset>
      <legend className="font-bold">Additional property checks</legend>
      <p>Mark any essential for all examples. These three checks affect the property index and can block personal scoring. They carry no extra preference weight.</p>
      <div className="grid gap-3 md:grid-cols-3">
        {(Object.keys(extraChecks) as Physical[]).map(k=><div key={k}>
          <label>{extraChecks[k]}
            <select className={input} value={home.physical?.[k]??"Unknown"}
              onChange={e=>replace({physical:{...home.physical,[k]:e.target.value as Evidence}})}>
              {["Unknown","Met","Unmet"].map(v=><option key={v}>{v}</option>)}
            </select>
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={mandatory.includes(k)}
              aria-label={"Essential for all homes — "+extraChecks[k]}
              onChange={e=>setMandatory(e.target.checked?[...mandatory,k]:mandatory.filter(x=>x!==k))}/>Essential for all homes
          </label>
        </div>)}
      </div>
    </fieldset>
    <h3 className="text-xl font-bold">{area.name} · Home {home.id}</h3>
    <IndexCards index={indexFor([current])}/>
    {current.physicalBlocks.map(k=><p key={k}>{extraChecks[k]} — {home.physical?.[k]??"Unknown"} · essential</p>)}
    <p role="status">Home {home.id} · {result.status} · {span(result.range?.low??null,result.range?.high??null)}</p>
    {result.failed.length>0 && <p>Essential conflicts — {result.failed.map(k=>labels[k]).join(", ")}</p>}
    {result.missing.length>0 && <p>Verify before scoring — {result.missing.map(k=>labels[k]).join(", ")}</p>}
    <h3 className="text-xl font-bold">Your comparison group · {cohort.length} homes</h3>
    <IndexCards index={indexFor(cohort)}/>
    <p>Only example evidence contributes. These checks cannot certify accessibility.</p>
    <ul>{cohort.map(r=><li key={r.home.id} className="border-t py-2">
      <button className={button} onClick={()=>select(r.home.id)}>Review Home {r.home.id}</button>
      {" "}{districts.find(a=>a.id===r.home.council)?.name} · {r.result.status} · {span(r.result.range?.low??null,r.result.range?.high??null)}
    </li>)}</ul>
    <details>
      <summary className="min-h-11 cursor-pointer font-bold">Group your homes by council</summary>
      {peers.map(peer=>{
        const group=cohort.filter(r=>r.home.council===peer.id);
        if(!group.length) return null;
        return <div className="border-t py-2" key={peer.id}><strong>{peer.name} · {group.length} homes</strong>
          <IndexCards index={indexFor(group)}/></div>;
      })}
    </details>
    <p>Only homes you entered contribute to this group. It does not represent the local market.</p>
    <button className={button} onClick={()=>{if(window.confirm("Clear all home examples?")) {add(true);setMandatory([]);}}}>Clear all home examples</button>
  </section></CouncilContext.Provider>;
}
