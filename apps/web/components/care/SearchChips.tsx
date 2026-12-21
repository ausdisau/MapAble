"use client";

import { useState } from "react";
import { districts } from "@/lib/social/districts";
import { empty,keys,keywords,terms,validated,type Query } from "@/lib/social/keyword-search";

function Chips({q,change}:{q:Query;change:(q:Query)=>void}) {
  const chips:[string,Partial<Query>][]=[];
  if(q.properties) chips.push(["Entered homes",{properties:false}]);
  if(q.region) chips.push([q.region+" Sydney",{region:null}]);
  for(const a of q.councils) chips.push([a,{councils:q.councils.filter(v=>v!==a)}]);
  for(const k of q.must) chips.push([terms[k],{must:q.must.filter(v=>v!==k)}]);
  if(q.maximum!==null) chips.push(["Home ≤ $"+q.maximum+"/week",{maximum:null}]);
  if(q.median!==null) chips.push(["2021 median ≤ $"+q.median+"/week",{median:null}]);
  return <div className="flex flex-wrap gap-2">{chips.map(([name,patch])=>
    <button key={name} aria-label={"Remove "+name} onClick={()=>change({...q,...patch})}
      className="min-h-11 rounded-full bg-mapable-navy px-4 text-white">{name} ×</button>)}</div>;
}

const style="min-h-11 max-w-full rounded-xl border border-slate-400 bg-white px-3";
export function SearchChips({q,change,ai}:{q:Query;change:(q:Query)=>void;ai:boolean}){
  const [text,type]=useState("");
  const [preview,review]=useState<Query|null>(null);
  const [price,setPrice]=useState("");
  const [busy,wait]=useState(false);
  const [message,say]=useState("");
  function apply(value:Query){
    change(value);review(null);say("");type("");setPrice("");
  }
  async function search(remote:boolean){
    if(busy || !text.trim()) return;
    wait(true);review(null);say("");
    try {
      let next;
      if(remote){
        const res=await fetch("/api/care/liveability-search",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({consent:true,message:text.trim(),mode:"observatory"})});
        if(!res.ok) throw new Error();
        next=validated(await res.json());
      } else next=keywords(text);
      if(!next) say("Please clarify the council, feature or weekly rent. Current filters are unchanged.");
      else {review(next);say("Review recognised terms. Applying replaces the search chips only.");}
    }catch{say("AI unavailable. Use local search or the filters below.");}
    finally{wait(false);}
  }
  return <section className="space-y-3 rounded-xl border border-slate-300 p-4" aria-label="Community and property search">
    <h2 className="text-xl font-bold">Find communities and homes</h2>
    <p>Search across ten councils and your fictional home examples. Try “Ryde or Canada Bay”, “Western Sydney median rent under $500” or “Step-free homes up to $600”.</p>
    <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();search(false);}}>
      <label className="min-w-0 flex-1">Keywords or a sentence
        <input className={style+" block w-full"} value={text} maxLength={400} disabled={busy} autoComplete="off"
          onChange={e=>{type(e.target.value);review(null);say("");}}/>
      </label>
      <button disabled={busy||!text.trim()} className={style+" self-end"}>Preview locally</button>
      {ai && <button type="button" disabled={busy||!text.trim()} className={style+" self-end"} onClick={()=>search(true)}>Send to OpenAI for preview</button>}
    </form>
    <p className="text-sm">Local search recognises keywords and can miss details. {ai?"Only the OpenAI button sends this message externally. Use fictional details only.":""}</p>
    <p role="status">{busy?"Searching…":message}</p>
    {preview && <div className="space-y-2 rounded-xl bg-mapable-surface p-3">
      <strong>Proposed filters</strong><Chips q={preview} change={review}/>
      <button className={style} onClick={()=>apply(preview)}>Apply search</button>
      <button className={style} onClick={()=>{review(null);say("");}}>Discard</button>
    </div>}
    <p className="font-bold">Active filters</p>
    <fieldset disabled={busy}><Chips q={q} change={apply}/></fieldset>
    <fieldset disabled={busy} className="flex min-w-0 flex-wrap gap-2">
      <select aria-label="Add council" value="" className={style} onChange={e=>apply({...q,councils:[...q.councils,e.target.value]})}>
        <option disabled value="">Add council</option>
        {districts.filter(a=>!q.councils.includes(a.name)).map(a=><option key={a.id}>{a.name}</option>)}
      </select>
      <select aria-label="Catchment" className={style} value={q.region??""} onChange={e=>apply({...q,region:(e.target.value||null) as Query["region"]})}>
        <option value="">All catchments</option>{["Northern","Western","Inner"].map(s=><option key={s}>{s}</option>)}
      </select>
      <select aria-label="Require feature" value="" className={style} onChange={e=>apply({...q,must:[...q.must,e.target.value as typeof keys[number]]})}>
        <option disabled value="">Require feature</option>
        {keys.filter(k=>!q.must.includes(k)).map(k=><option key={k} value={k}>{terms[k]}</option>)}
      </select>
      <button className={style} aria-pressed={q.properties} onClick={()=>apply({...q,properties:!q.properties})}>Entered homes only</button>
      <label>Weekly A$ <input className={style+" w-24"} inputMode="numeric" maxLength={5} value={price}
        onChange={e=>{if(/^\d{0,5}$/.test(e.target.value))setPrice(e.target.value);}}/></label>
      <button className={style} disabled={!price} onClick={()=>apply({...q,maximum:Number(price)})}>Set home limit</button>
      <button className={style} disabled={!price} onClick={()=>apply({...q,median:Number(price)})}>Set 2021 median limit</button>
      <button className={style} onClick={()=>apply(empty)}>Clear search</button>
    </fieldset>
    <p>Any selected council can match. Every required feature must be met in the same example. Unknowns are excluded. Search does not change your liveability priorities.</p>
  </section>;
}
