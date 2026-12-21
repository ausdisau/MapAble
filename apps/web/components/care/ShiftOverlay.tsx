"use client";

import dynamic from "next/dynamic";
import { Component, useState, type ReactNode } from "react";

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

export function ShiftOverlay({ filter, day, time, transit, enabled, choose }: {
  filter:Filter; day:number; time:number; transit:SampleTransit; enabled:boolean; choose:(area:string)=>void;
}) {
  const [view,display] = useState<DirectoryViewMode>("list");
  const [layers,setLayers] = useState([true,true,true]);
  const [radius,setRadius] = useState(500);
  const rows = compareSites(filter,day,time,transit,radius);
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
      <button className={mapablePublicSecondaryButtonClass} aria-pressed={r.area===filter.area}
        onClick={()=>choose(r.area)}>{r.area===filter.area?"Selected":"Select"} {r.area}</button>
    </article>)}
  </div>;
  return <section className={mapablePublicCardClass}>
    <h2 className="text-2xl">Care, homes and transport</h2>
    <p className="my-2 font-bold" role="status">{days[day]} · {windows[time]} {time===4?"(ends next day)":""} · Sydney time · {filter.service}</p>
    <p>Simulation only. Shift pins represent areas. Homes and stops are fictional. Straight-line distance and daily service hours cannot confirm a step-free journey, arrival in time or a return trip. Housing features require inspection.</p>
    <fieldset className="my-3 flex flex-wrap items-center gap-4">
      <legend className="font-bold">Show layers</legend>
      {["S · Shifts","H · Homes","T · Transport"].map((name,i)=>
        <label className="flex min-h-11 items-center gap-2" key={name}>
          <input type="checkbox" className="h-5 w-5" checked={layers[i]}
            onChange={()=>setLayers(layers.map((v,k)=>k===i?!v:v))}/>{name}
        </label>)}
      <label>Stop radius <select className="min-h-11 rounded-lg border p-2" value={radius} onChange={e=>setRadius(Number(e.target.value))}>
        {[250,500,800,1000].map(n=><option key={n} value={n}>{n} m</option>)}
      </select></label>
    </fieldset>
    {enabled ? <LazyMapPanel view={view} onViewChange={display} list={list} resultsPanelId="shift-map-results"
      map={<MapFallback><ShiftMap rows={rows} layers={layers} choose={choose}/></MapFallback>}
      statusMessage="Map view loads external map tiles. Select a pin or an area below to update the weekly grid."/>
      : <><p className="mb-3">Map disabled in this environment. Compare areas below.</p>{list}</>}
  </section>;
}
