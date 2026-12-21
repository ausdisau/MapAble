"use client";

import { criteria, defaults, domains, groups, labels, type Priorities } from "@/lib/social/liveability";
import type { Comparison } from "@/lib/social/compare-areas";
import { mapablePublicSecondaryButtonClass } from "@/lib/marketing/public-page-styles";

export function PrioritiesPanel({p,change,requireCare}:{
  p:Priorities; change:(value:Priorities)=>void; requireCare:boolean;
}) {
  const total = domains.reduce((sum,key)=>sum+p.weights[key],0);
  function limit(key:"rent"|"minutes"|"radius", title:string, options:number[]) {
    return <label className="font-semibold">{title}
      <select className="mt-1 block min-h-11 w-full rounded-xl border border-slate-400 bg-white px-3"
        value={p[key]} onChange={e=>change({...p,[key]:Number(e.target.value)})}>
        {options.map(n=><option key={n} value={n}>{n}</option>)}
      </select>
    </label>;
  }
  return <div className="my-5 space-y-4 rounded-xl bg-mapable-surface p-4">
    <h3 className="text-xl font-bold">My liveability priorities</h3>
    <p>Compare fictional areas for this shift. These example settings stay in this page until reset or reload. No personal details are needed.</p>
    <div className="grid gap-3 sm:grid-cols-3">
      {limit("rent","Maximum weekly rent (A$)",[250,300,350,400,450,500,550,600,650,700,800,900,1000])}
      {limit("minutes","One-way commute (minutes)",[15,30,45,60,90,120])}
      {limit("radius","Stop radius (metres)",[250,500,800,1000])}
    </div>
    <fieldset>
      <legend className="font-bold">Essentials</legend>
      <p>Any unmet or unknown essential stops scoring. A required care filter also makes the shift essential.</p>
      <div className="grid gap-x-4 sm:grid-cols-2">
        {criteria.map(key=>{
          const locked = key==="shift" && requireCare;
          return <label key={key} className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="h-5 w-5 shrink-0" disabled={locked}
              checked={locked || p.essential.includes(key)}
              onChange={e=>change({...p,essential:e.target.checked?[...p.essential,key]:p.essential.filter(k=>k!==key)})}/>
            {labels[key]}{locked?" (required by filter)":""}
          </label>;
        })}
      </div>
    </fieldset>
    <fieldset>
      <legend className="font-bold">Relative importance · 0 to 100 each</legend>
      <p>Zero removes a preference from the score. Essentials still apply. Each group divides its weight equally among its checks.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {domains.map(k=><label key={k} className="mt-2 font-semibold capitalize">{k}
          <select value={p.weights[k]} className="ml-2 min-h-11 rounded-lg border border-slate-400 bg-white p-2"
            onChange={e=>change({...p,weights:{...p.weights,[k]:Number(e.target.value)}})}>
            {Array.from({length:21},(_,i)=><option key={i} value={i*5}>{i*5}</option>)}
          </select></label>)}
      </div>
      <p role="status" className="mt-2">{total ? "Total weight "+total+" · scaled to 100" : "Choose at least one positive weight to see scores."}</p>
    </fieldset>
    <button className={mapablePublicSecondaryButtonClass} onClick={()=>change(defaults)}>Reset priorities</button>
  </div>;
}

export function AreaResult({row}:{row:Comparison[number]}) {
  const {result,place,facts} = row;
  const {range,failed,missing} = result;
  return <div className="space-y-2 border-t pt-3">
    <p>Rent {place?"A$"+place.rent+" per week":"unknown"} · Community venue nearby — {facts.community}</p>
    <p className="font-bold" role="status">{range ? "Preference match "+(range.low===range.high ?
      Math.round(range.low) : Math.floor(range.low)+"–"+Math.ceil(range.high))+" / 100" : result.status+" · unscored"}</p>
    {failed.length>0 && <p>Unmet — {failed.map(k=>labels[k]).join(", ")}</p>}
    {missing.length>0 && <p>Check — {missing.map(k=>labels[k]).join(", ")}</p>}
    <details>
      <summary className="min-h-11 cursor-pointer font-semibold underline">How {row.area} compares</summary>
      {result.parts.map(part=><div key={part.domain} className="my-3">
        <p className="font-bold capitalize">{part.domain} · weight {part.weight}</p>
        {groups[part.domain].map(k=><p key={k}>{labels[k]} — {facts[k]}</p>)}
      </div>)}
    </details>
  </div>;
}
