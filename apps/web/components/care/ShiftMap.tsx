"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import { useMapConfig } from "@/components/map/MapProvider";
import { useMapInstance } from "@/lib/map/hooks/useMapInstance";
import type { Comparison } from "@/lib/social/compare-areas";

export default function ShiftMap({ rows, layers, choose }: {
  rows:Comparison; layers:boolean[]; choose:(area:string)=>void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const {styleUrl, attribution} = useMapConfig();
  const map = useMapInstance(ref,{styleUrl,center:{lat:-33.84,lng:151.17,zoom:11}});
  const [error,setError] = useState(false);
  useEffect(() => {
    if (!map) return;
    const failed = () => setError(true);
    map.on("error",failed);
    map.fitBounds([[151.13,-33.88],[151.21,-33.805]],{padding:30,duration:0});
    return () => { map.off("error",failed); };
  },[map]);

  useEffect(() => {
    if (!map) return;
    const markers:maplibregl.Marker[] = [];
    rows.forEach((r,i) => {
      const pins = [
        {lat:r.lat+0.009,lng:r.lng-0.009,text:"S"+(i+1)+" · "+r.slot.count,detail:"Shift "+r.slot.state,color:"#174775"},
        {lat:r.lat,lng:r.lng,text:"H"+(i+1)+(r.housing?" ✓":" ?"),detail:r.entry+", bathroom "+r.bath,color:"#006951"},
        {lat:r.stop[0],lng:r.stop[1],text:"T"+(i+1)+(r.travel==="Within sample criteria"?" ✓":" ?"),detail:r.travel,color:"#71358a"},
        ...(r.job ? [{lat:r.job.lat,lng:r.job.lng,text:"E"+(i+1),
          detail:r.job.title+" · Step-free workplace "+r.facts.workplace+" · "+r.result.status,
          color:"#92400e"}] : []),
      ];
      pins.forEach((p,k) => {
        if (!layers[k]) return;
        const el = document.createElement("button");
        el.type = "button";
        el.className = "rounded-full border-2 border-white px-2 py-1 font-bold text-white shadow-lg focus-visible:outline focus-visible:outline-4";
        el.style.backgroundColor = p.color;
        el.textContent = p.text;
        el.title = r.area+" · "+p.detail+" · Select area";
        el.setAttribute("aria-label",el.title);
        el.onclick = () => choose(r.area);
        markers.push(new maplibregl.Marker({element:el,offset:[[-40,0,40,20][k],[-36,0,36,-28][k]]}).setLngLat([p.lng,p.lat]).addTo(map));
      });
    });
    return () => { markers.forEach(marker => marker.remove()); };
  },[map,rows,layers,choose]);

  return <>
    <div ref={ref} className="h-[420px] w-full" />
    <p className="p-2 text-sm">{attribution} · Fictional pins. E marks an example workplace. Offset pins show team counts. ✓ means sample criteria met. ? means review details below.</p>
    {error && <p role="status">Map data may be incomplete. Use the list below.</p>}
  </>;
}
