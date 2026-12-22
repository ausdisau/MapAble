"use client";

import type { Verified } from "@/lib/social/verified-assessments";
import { AreaBenchmarks } from "./AreaBenchmarks";
import { NationalMarket } from "./NationalMarket";
import { Observatory } from "./Observatory";

import { empty,matching } from "@/lib/social/keyword-search";
import { SearchChips } from "./SearchChips";
import { CouncilContext,DistrictIndex } from "./IndexCards";
import { fieldCount,reconcile,type PropertyIndex } from "@/lib/social/property-index";
import { terms } from "@/lib/social/keyword-search";
import { useContext,useState,useEffect,useMemo,useRef } from "react";
import {
  descriptions, g18, metrics, vacancies, type District, type Sector,
} from "@/lib/social/districts";
import { sources } from "@/lib/social/public-evidence";

const notes = {
  Care:"Unpaid help includes assistance given in the two weeks before Census night. Neither carers nor NDIS participants count available paid shifts.",
  Transport:"One reference station per council. The TfNSW directory lists lifts at these stations. Check outages, paths and return services separately. Census travel reflects pandemic conditions.",
  Employment:"Resident counts describe the labour market. Job ads below cover the whole state. No local openings or adjustments have been verified.",
  Housing:"Rented stock includes occupied rentals. Neither vacancies nor dwelling accessibility can be inferred from Census rent.",
};

function Departure({area}:{area:District}) {
  const [status,show]=useState("");
  const [busy,setBusy]=useState(false);
  async function check() {
    setBusy(true);
    show("Checking departure board…");
    try {
      const r=await fetch("/api/care/district-board?lga="+area.id,{cache:"no-store"});
      if(!r.ok) throw new Error();
      const data=await r.json();
      if(data.id!==area.id || data.stop!==area.stop || !Number.isFinite(data.at) || data.at<Date.now()) throw new Error();
      show((data.estimated?"Estimated":"Scheduled")+" at "+new Date(data.at).toLocaleString("en-AU",{timeZone:"Australia/Sydney"})+" Sydney time. Refresh before travel.");
    } catch {show("Departure unavailable. Check the linked station board.");}
    finally {setBusy(false);}
  }
  return <div>
    <a className="underline" href={"https://transportnsw.info/stop?q="+area.stop}>{area.station} Station</a>
    <button className="ml-2 min-h-11 rounded-lg border px-2" disabled={busy} onClick={check}
      aria-label={"Check departure at "+area.station}>Check departure</button>
    <p role="status">{status}</p>
  </div>;
}

export function DistrictComparison({totals,verified=null}:{verified?:Verified|null;totals:Record<string,number|null>}) {
  const [sector,setSector]=useState<Sector>("Care");
  const ctx=useContext(CouncilContext);
  const [query,update]=useState(empty);
  const previous=useRef<PropertyIndex>();
  const entries=ctx?.entries;
  const index=useMemo(()=>reconcile(previous.current,entries?.flatMap(e=>e.group)??[]),[entries]);
  useEffect(()=>{previous.current=index;},[index]);
  const result=matching(query,entries??[],index);
  const scoped=ctx?{...ctx,entries:result.entries,open:(a:District)=>ctx.open(a,result.entries.find(e=>e.area.id===a.id)?.group[0]?.home.id)}:null;
  const [order,sort]=useState("name");
  const keys:readonly (keyof typeof descriptions)[]=metrics[sector];
  const rows=result.areas.sort((a,b)=>{
    const key=keys.find(k=>k===order);
    return key ? b[key]-a[key] : a.name.localeCompare(b.name);
  });
  const field="ml-2 min-h-11 max-w-full rounded-lg border bg-white px-2";
  return <div className="space-y-3">
    <details className="rounded-3xl bg-slate-50 p-4">
      <summary className="min-h-11 cursor-pointer text-lg font-bold">National disability markets · 548 areas</summary>
      <NationalMarket/>
    </details>
    <details className="rounded-3xl bg-slate-50 p-4">
      <summary className="min-h-11 cursor-pointer text-lg font-bold">Community benchmarks · Australia and Sydney</summary>
      <AreaBenchmarks/>
    </details>
    <SearchChips q={query} change={update} ai={!!ctx?.ai}/>
    <details className="rounded-xl border p-3">
      <summary className="min-h-11 cursor-pointer font-bold">Property index · {index.docs.size} entered examples</summary>
      <p>Every known field adds evidence, including an unmet requirement. Progress measures completeness only. No inspections or listings are verified here.</p>
      {!index.docs.size && <p>Enter a rent or an access check in the benchmark editor, or open the example importer below.</p>}
      {ctx && <a href="#example-import" className="inline-block min-h-11 underline">Go to example importer</a>}
      {Array.from(index.docs.values()).map(doc=>{
        const area=entries?.find(e=>e.area.id===doc.council)?.area;
        const known=fieldCount-doc.unknown.length;
        return <article key={doc.id} className="mt-3 border-t pt-2">
          <h3 className="font-bold">Home {doc.id} · {area?.name}</h3>
          <progress className="mr-2" aria-label={"Evidence for Home "+doc.id} max={fieldCount} value={known}/>
          {known}/{fieldCount} known · {doc.met.length} met · {doc.unmet.length} unmet
          {doc.unknown.length>0 && <p>Missing — {doc.unknown.map(k=>terms[k]).join(", ")}</p>}
          {area && <button className={field} onClick={()=>ctx?.open(area,doc.id)}>Edit Home {doc.id}</button>}
        </article>;
      })}
    </details>
    <p role="status">{rows.length} matching councils · {result.found.length} entered homes</p>
    {!rows.length && <p>No matches. Remove a chip or enter an example in the benchmark editor below. No live rental listings are searched.</p>}
    <div className="flex flex-wrap gap-2">{result.found.map(r=>{
      const area=rows.find(a=>a.id===r.home.council)!;
      return <button key={r.home.id} className={field} onClick={()=>ctx?.open(area,r.home.id)}>
        Review Home {r.home.id} · {area.name} · {r.home.rent?"$"+r.home.rent+"/week":"Rent unknown"} · {r.result.status}
      </button>;
    })}</div>
    <CouncilContext.Provider value={scoped}>
    {rows.length>0 && <Observatory verified={verified} matches={rows.map(a=>a.id)}/>} 
    <div className="flex flex-wrap gap-2">
      {(Object.keys(metrics) as Sector[]).map(k=>
        <button key={k} aria-pressed={sector===k} className={"min-h-11 rounded-xl border px-4 font-bold "+(sector===k?"bg-mapable-navy text-white":"bg-white")}
          onClick={()=>{setSector(k);sort("name");}}>{k}</button>)}
    </div>
    <div className="flex flex-wrap gap-3">

      <label className="min-w-0">Order<select className={field+" w-52"} value={order} onChange={e=>sort(e.target.value)}>
        <option value="name">Council name</option>
        {keys.map(k=><option key={k} value={k}>Highest first · {descriptions[k]}</option>)}
      </select></label>
    </div>
    <p role="status" className="font-bold">{sector} · {rows.length} councils · ABS Census 2021</p>
    <p>{notes[sector]}</p>
    <p>MapAble index · Compare the homes you enter under your current shift and priorities. Only your examples contribute. Directory listings and population statistics do not establish personal access. Select Grid if no shift is visible.</p>
    {sector==="Employment" && <p><a className="underline" href={vacancies}>Jobs and Skills Australia · November 2026 (DOCX)</a> · NSW recorded about 59,900 online job ads.</p>}
    <div className="grid gap-3 md:grid-cols-2">
      {rows.map(area=><article className="rounded-xl border border-slate-300 p-4" key={area.id}>
        <h3 className="text-lg font-bold">{area.name}</h3>
        <a className="underline" href={sources.census.replace("16700",area.id)}>ABS QuickStats · LGA {area.id}</a>
        <dl className="mt-3 space-y-2">{keys.map(k=><div className="flex justify-between gap-2" key={k}>
          <dt>{descriptions[k]}</dt><dd className="font-bold tabular-nums">{area[k].toLocaleString("en-AU")}</dd>
        </div>)}</dl>
        {sector==="Care" && <p className="mt-3"><a className="underline" href={sources.directory}>NDIS participants · September 2026</a> · {totals[area.id]?.toLocaleString("en-AU") ?? "Unverified"}</p>}
        {sector==="Transport" && <Departure area={area}/>}
        <DistrictIndex area={area}/>
      </article>)}
    </div>
    </CouncilContext.Provider>
    <p className="text-sm">Source · Australian Bureau of Statistics, Census 2021 QuickStats and <a className="underline" href={g18}>G18 v1.0.0 (CSV)</a>. G18 saved response retrieved 28 November 2026 UTC. QuickStats and station directory checked 22 December 2026. © Commonwealth of Australia · <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</p>
  </div>;
}
