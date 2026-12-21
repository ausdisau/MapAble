"use client";

import dynamic from "next/dynamic";
import { Component, useState, type ReactNode } from "react";

import { AreaResult, PrioritiesPanel } from "./LiveabilityPanel";
import type { Priorities } from "@/lib/social/liveability";
import type { Opportunities } from "@/lib/social/sample-opportunities";
import { compareAreas } from "@/lib/social/compare-areas";
import { LazyMapPanel, type DirectoryViewMode } from "@/components/map/LazyMapPanel";
import { compareSites, type SampleTransit } from "@/lib/care/shift-overlay";
import { days, windows, type Filter } from "@/lib/care/shift-preview";
import { mapablePublicCardClass, mapablePublicSecondaryButtonClass } from "@/lib/marketing/public-page-styles";

const ShiftMap = dynamic(() => import("./ShiftMap"), { ssr:false, loading:() => <p>Loading map…</p> });

class MapFallback extends Component<{children:ReactNode}> {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() {
    return this.state.failed ? <p role="status">Map unavailable. Use the area list below.</p> : this.props.children;
  }
}

export function ShiftOverlay({ priorities, change, jobs, filter, day, time, transit, enabled, choose }: {
  priorities:Priorities; change:(p:Priorities)=>void; jobs:Opportunities;
  filter:Filter; day:number; time:number; transit:SampleTransit; enabled:boolean; choose:(area:string)=>void;
}) {
  const [view,display] = useState<DirectoryViewMode>("list");
  const [layers,setLayers] = useState([true,true,true,true]);
  const {radius} = priorities;
  const requireCare = filter.required.length>0;
  const rows = compareAreas(compareSites(filter,day,time,transit,radius),jobs,priorities,requireCare);
  const list = <div className="grid gap-3 lg:grid-cols-3">
    {rows.map((r,i) => <article key={r.area} className="space-y-2 rounded-xl border border-slate-300 p-4">
      <h3 className="text-lg font-bold">{i+1} · {r.area}</h3>
      {layers[0] && <p><strong>S{i+1} · {r.slot.state}</strong> · {r.slot.count} teams reported</p>}
      {layers[1] && <p><strong>H{i+1} · {r.housing?"Both features reported":"Check access"}</strong><br/>
        Entry — {r.entry}. Bathroom — {r.bath}.</p>}
      {layers[2] && <p><strong>T{i+1} · {r.travel}</strong><br/>
        {r.metres} m from sample home · {r.metres <= radius?"inside":"outside"} radius<br/>
        Wheelchair access — {r.transit?.access ?? "unknown"}<br/>
        Shift start and finish within daily span — {r.span?"yes":"no"}<br/>
        Delay — {r.transit?.delay == null?"unknown":r.transit.delay+" min"}</p>}
      {layers[3] && (r.job ? <p>
        <strong>E{i+1} · {r.job.title}</strong> · {r.job.type.replace(/_/g," ")}<br/>
        Step-free workplace — {r.facts.workplace}<br/>
        Flexible hours — {r.facts.flexible} · Remote — {r.facts.remote}<br/>
        Sample one-way commute — {r.job.minutes==null?"Unknown":r.job.minutes+" min"}
      </p> : <p>Job evidence unavailable</p>)}
      <AreaResult row={r}/>
      <button className={mapablePublicSecondaryButtonClass} aria-pressed={r.area===filter.area}
        onClick={()=>choose(r.area)}>{r.area===filter.area?"Selected":"Select"} {r.area}</button>
    </article>)}
  </div>;
  return <section className={mapablePublicCardClass}>
    <h2 className="text-2xl">Care, homes, transport and employment</h2>
    <p className="my-2 font-bold" role="status">{days[day]} · {windows[time]} {time===4?"(ends next day)":""} · Sydney time · {filter.service}</p>
    <p>Simulation only. Shift pins represent areas. Homes and stops are fictional. Straight-line distance and daily service hours cannot confirm a step-free journey, arrival in time or a return trip. Housing features require inspection.</p>
    <PrioritiesPanel p={priorities} change={change} requireCare={requireCare}/>
    <p>Scores compare area features only. A range shows what happens if all unknown preferences fail or all pass. Commutes are fictional estimates independent of shift times. Check actual work hours and travel separately.</p>
    <fieldset className="my-3 flex flex-wrap items-center gap-4">
      <legend className="font-bold">Show layers · visibility does not change scores</legend>
      {["S · Shifts","H · Homes","T · Transport","E · Employment"].map((name,i)=>
        <label className="flex min-h-11 items-center gap-2" key={name}>
          <input type="checkbox" className="h-5 w-5" checked={layers[i]}
            onChange={()=>setLayers(layers.map((v,k)=>k===i?!v:v))}/>{name}
        </label>)}

    </fieldset>
    {enabled ? <LazyMapPanel view={view} onViewChange={display} list={list} resultsPanelId="shift-map-results"
      map={<MapFallback><ShiftMap rows={rows} layers={layers} choose={choose}/></MapFallback>}
      statusMessage="Map view loads external map tiles. Select a pin or an area below to update the weekly grid."/>
      : <><p className="mb-3">Map disabled in this environment. Compare areas below.</p>{list}</>}
  </section>;
}
