"use client";

import { defaults } from "@/lib/social/liveability";
import type { Opportunities } from "@/lib/social/sample-opportunities";
import { ShiftOverlay } from "@/components/care/ShiftOverlay";
import type { SampleTransit } from "@/lib/care/shift-overlay";
import { useState } from "react";

import {
  areas, coverage, days, delivery, initial, interpret, needs, services, windows,
  type Evidence, type Filter,
} from "@/lib/care/shift-preview";
import {
  mapablePublicCardClass as card,
  mapablePublicPrimaryButtonClass as primary,
  mapablePublicSecondaryButtonClass as secondary,
} from "@/lib/marketing/public-page-styles";

const colours: Record<Evidence,string> = {
  Reported:"bg-emerald-100 text-emerald-950",
  Check:"bg-amber-100 text-amber-950",
  Gap:"bg-rose-100 text-rose-950",
  Unknown:"bg-slate-100 text-slate-800",
};
const field = "mt-1 min-h-11 w-full rounded-xl border border-slate-400 bg-white px-3 py-2";
const focus = "focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-mapable-brand";
const label = (day:number,time:number) => days[day] + " · " + windows[time] + (time === 4 ? " next day" : "");

export function ShiftAvailability({transit,mapEnabled,jobs}:{jobs:Opportunities;transit:SampleTransit;mapEnabled:boolean}) {
  const [priorities,setPriorities] = useState(defaults);
  const [f,set] = useState<Filter>(initial);
  const [selected,pick] = useState(0);
  const [view,show] = useState("Grid");
  const [query,ask] = useState("");
  const [answer,say] = useState("Try “Weekend morning in Demo East with AAC”.");
  const [draft,edit] = useState<string | null>(null);
  const [scheduled,plan] = useState("40");
  const [actual,record] = useState("28");
  const result = delivery(scheduled,actual);
  const slots = coverage(f);
  const visible = view === "Gaps" ? slots.filter(c => c.state !== "Reported") : slots;
  const active = visible.find(c => c.time * 7 + c.day === selected) ?? visible[0];
  const reports = slots.filter(c => c.state === "Reported").length;
  function update(next:Filter) {
    set(next); pick(-1); edit(null); say("Filters updated. Check the selected requirements below.");
  }
  function select(key:"area"|"service"|"week"|"period",title:string,options:string[]) {
    return <label className="font-semibold">{title}
      <select className={field} value={f[key]} onChange={e=>update({...f,[key]:e.target.value})}>
        {options.map(v=><option key={v}>{v}</option>)}
      </select>
    </label>;
  }
  function changeView(v:string) { show(v); edit(null); }
  function prompt(raw:string) {
    const q = raw.trim().toLowerCase();
    if(q==="find gaps") {
      changeView("Gaps");
      say((slots.length-reports)+" windows need attention, including unknowns.");
    } else if(q==="compare areas") {
      say(areas.map(area=>{
        const all = coverage({...f,area});
        return area+" · "+all.filter(c=>c.state==="Reported").length+"/"+all.length+" reported";
      }).join("\n"));
    } else if(q==="check travel" || q==="check backup") {
      const key = q==="check travel" ? "Travel" : "Backup";
      say(active ? label(active.day,active.time)+"\n"+(active.rows.map(r=>r.name+" · "+key+" "+(r.facts[key]===null?"unknown":r.facts[key]?"reported":"unavailable")).join("\n") || "No team evidence.") : "Select a window first.");
    } else {
      const next = interpret(f,raw);
      if(next) {
        update(next); changeView("Grid");
        say([next.area,next.service,next.week,next.period,...next.required].join(" · ")+"\nOnly recognised terms were applied. Check filters before using these results.");
      } else say("Try a demo area, service, time band or requirement. Use the filters for exact choices.");
    }
    ask("");
  }
  function slotButton(c:typeof slots[number]) {
    const id = c.time*7+c.day;
    return <button type="button" key={id} aria-pressed={active===c}
      aria-label={label(c.day,c.time)+", "+c.state+", "+c.count+" reported teams"}
      className={colours[c.state]+" min-h-14 w-full rounded-xl border-2 p-2 text-sm font-bold "+focus+(active===c?" border-mapable-navy":" border-transparent")}
      onClick={()=>{pick(id);edit(null);}}>
      {c.state}{c.count>0?" · "+c.count:""}
    </button>;
  }
  return <div className="space-y-6">
    <section className={card} aria-label="Filter shift evidence">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {select("area","Area",areas)}
        {select("service","Support",services)}
        {select("week","Days",["All days","Weekdays","Weekend"])}
        {select("period","Time",["All windows",...windows])}
      </div>
      <fieldset className="mt-5">
        <legend className="font-bold">Required evidence</legend>
        <div className="flex flex-wrap items-center gap-x-5">
          {needs.map(n=><label key={n} className="flex min-h-11 items-center gap-2">
            <input className="h-5 w-5" type="checkbox" checked={f.required.includes(n)}
              onChange={e=>update({...f,required:e.target.checked?[...f.required,n]:f.required.filter(v=>v!==n)})}/>{n}
          </label>)}
          <button className={secondary} onClick={()=>prompt("reset")}>Reset filters</button>
        </div>
      </fieldset>
    </section>
    {active ? <ShiftOverlay jobs={jobs} priorities={priorities} change={setPriorities} filter={f} day={active.day} time={active.time} transit={transit} enabled={mapEnabled}
      choose={area=>{
        update({...f,area});
        pick(active.time*7+active.day);
        changeView("Grid");
      }}/> : <p>Choose Grid or List to compare a shift across areas.</p>}
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 space-y-6">
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl">Weekly coverage</h2>
            <div className="flex flex-wrap gap-2">{["Grid","List","Gaps"].map(v=>
              <button key={v} className={view===v?primary:secondary} aria-pressed={v===view} onClick={()=>changeView(v)}>{v}</button>)}</div>
          </div>
          <p role="status" className="my-4 font-semibold">{reports} of {slots.length} windows reported · {slots.filter(c=>c.state==="Gap").length} known gaps · {slots.filter(c=>c.state==="Check").length} to check · {slots.filter(c=>c.state==="Unknown").length} unknown</p>
          <p className="mb-3 text-sm">Reported counts teams meeting selected requirements. Check means missing evidence for a reported window. Gap means all listed teams report a conflict. Unknown includes missing schedules or no teams.</p>
          {view==="Grid" ? <div className="overflow-x-auto p-1">
            <table className="w-full border-separate border-spacing-1 text-left">
              <caption className="sr-only">Illustrative week in {f.area}. Overnight ends the following day.</caption>
              <thead><tr><th scope="col">Time</th>{days.map((d,i)=>slots.some(c=>c.day===i)&&<th scope="col" className="text-center" key={d}>{d.slice(0,3)}</th>)}</tr></thead>
              <tbody>{windows.map((w,i)=>slots.some(c=>c.time===i)&&<tr key={w}>
                <th scope="row" className="text-sm">{w}</th>{slots.filter(c=>c.time===i).map(c=><td key={c.day}>{slotButton(c)}</td>)}
              </tr>)}</tbody>
            </table>
          </div> : <div className="space-y-2">{visible.length===0&&<p>Every selected window has a reported lead.</p>}
            {visible.map(c=><div key={label(c.day,c.time)} className="grid items-center gap-2 sm:grid-cols-2">
              <span>{label(c.day,c.time)}</span>{slotButton(c)}</div>)}</div>}
          <p className="mt-3 text-sm">Overnight ends the following day. Gaps view includes uncertain windows. Choose List for narrow screens.</p>
          {active&&<a className="mt-4 inline-block font-bold text-mapable-brand underline" href="#shift-details">Review selected shift</a>}
        </section>
        <section className={card}>
          <h2 className="text-xl">Compare demo areas</h2>
          {areas.map(area=>{
            const all=coverage({...f,area});
            const count=all.filter(c=>c.state==="Reported").length;
            return <button key={area} className={"mt-3 flex min-h-11 w-full flex-wrap items-center gap-3 rounded-xl p-2 "+focus+(area===f.area?" bg-mapable-surface":"")}
              aria-pressed={area===f.area} onClick={()=>update({...f,area})}>
              <span className="font-bold">{area}</span><progress aria-label={area+" reported windows"} className="min-w-16 flex-1 accent-emerald-700" max={all.length} value={count}/>
              <span>{count}/{all.length} reported</span></button>;
          })}
        </section>
        <section className={card}>
          <h2 className="text-xl">Support delivery</h2>
          <p>Compare example hours for the same period. This does not measure NDIS expenditure.</p>
          <div className="my-4 grid gap-3 sm:grid-cols-2">
            <label>Scheduled hours<input type="number" min="0" max="10000" step="any" className={field} value={scheduled} onChange={e=>plan(e.target.value)}/></label>
            <label>Delivered hours<input type="number" min="0" max="10000" step="any" className={field} value={actual} onChange={e=>record(e.target.value)}/></label>
          </div>
          <output>{!result?"Enter valid hours from 0 to 10,000.":(result.percent===null?"No scheduled percentage":result.percent+"% delivered")+" · "+Math.abs(result.difference)+(result.difference<0?" hours above schedule":" hours undelivered")}</output>
        </section>
      </div>
      <div className="space-y-6">
        <section className={card} id="shift-details" tabIndex={-1}>
          <h2 className="text-xl">Shift evidence</h2>
          {active?<><p className="my-3 font-bold" aria-live="polite">{label(active.day,active.time)} · {active.state}</p>
            {!active.rows.length&&<p>No team evidence for this combination.</p>}
            {active.rows.map(r=><div key={r.name} className="border-t border-slate-200 py-3">
              <h3>{r.name} · {r.state}</h3>
              <p>Window {r.window==="Y"?"reported":r.window==="N"?"unavailable":"unknown"}</p>
              {needs.map(n=><p key={n} className="text-sm">{n} · {r.facts[n]===null?"Unknown":r.facts[n]?"Reported":"Unavailable"}</p>)}
            </div>)}
            <p className="mb-4 text-sm">Check worker arrival and return travel, exact recurring dates and replacement cover. No shift is booked.</p>
            <button className={primary} onClick={()=>edit("Can you provide "+f.service.toLowerCase()+" in "+f.area+" for "+label(active.day,active.time)+"? Please confirm worker availability, travel costs, backup cover and minimum shift length."+(f.required.length?" Required support and evidence include "+f.required.join(", ")+".":"")+" Please reply in writing.")}>Draft enquiry</button>
            {draft!==null&&<label className="mt-3 block">Editable draft · no sending<textarea className={field} rows={8} value={draft} onChange={e=>edit(e.target.value)}/></label>}
          </>:<p>No windows to review.</p>}
        </section>
        <section className={card}>
          <h2 className="text-xl">Care Search Assistant</h2>
          <p className="my-2 text-sm">Local commands only. Use fictional details.</p>
          <div className="flex flex-wrap gap-2">{["Find gaps","Compare areas","Check travel","Check backup"].map(q=>
            <button key={q} className="min-h-11 rounded-xl border border-slate-300 px-3 text-sm font-bold" onClick={()=>prompt(q)}>{q}</button>)}</div>
          <p role="status" className="my-3 whitespace-pre-line rounded-xl bg-mapable-surface p-3">{answer}</p>
          <form onSubmit={e=>{e.preventDefault();prompt(query);}}>
            <label>Describe a shift<input className={field} maxLength={160} autoComplete="off" value={query} onChange={e=>ask(e.target.value)}/></label>
            <button className={primary+" mt-3"}>Apply to map</button>
          </form>
        </section>
      </div>
    </div>
  </div>;
}
