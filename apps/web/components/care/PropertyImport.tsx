"use client";

import { useState } from "react";
import { batch,type Example } from "@/lib/social/property-import";
import { district } from "@/lib/social/districts";
import type { Home } from "@/lib/social/benchmarks";

const button="min-h-11 rounded-xl border border-slate-400 bg-white px-3 font-semibold";
export function PropertyImport({homes,add}:{homes:Home[];add:(item:Example)=>void}) {
  const [queue,setQueue]=useState<Example[]>([]);
  const [message,say]=useState("");
  const [busy,wait]=useState(false);
  const known=new Set(homes.map(h=>h.sourceKey));
  const pending=queue.filter(x=>!known.has(x.key));
  async function read(file:File){
    setQueue([]);wait(true);
    try {
      if(file.size>32768) throw new Error();
      const data=batch.parse(JSON.parse(await file.text()));
      setQueue(data.homes.filter(x=>!known.has(x.key)));
      say("Validated "+data.homes.length+" examples. Existing keys are skipped.");
    } catch {
      say("Cannot import. Use the example format, unique demo keys and supported councils. Limit 12 records and 32 KB.");
    } finally {wait(false);}
  }
  return <details id="example-import" className="my-3 rounded-xl border p-3">
    <summary className="min-h-11 cursor-pointer font-bold">Progressively import example properties</summary>
    <p>Only fictional JSON examples. No addresses, names or medical records. Review and add one at a time. Pending and indexed records disappear on reload.</p>
    <a className="inline-block min-h-11 underline" download href="/examples/mapable-demo-homes.json">Download an example file</a>
    <label className="block">Select example file
      <input className="block min-h-11 max-w-full" type="file" accept=".json,application/json" disabled={busy}
        onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file) void read(file);}}/>
    </label>
    <p role="status">{busy?"Checking file…":message} {queue.length>0 && pending.length+" remaining."}</p>
    {pending.length>0 && homes.length>=12 && <p>All 12 slots are in use. Remove a home to continue.</p>}
    {pending.map(x=><div className="my-2 rounded-lg border p-2" key={x.key}>
      <strong>{district(x.council)?.name} · {x.key}</strong>
      <p>Rent {x.weeklyRent==null?"unknown":"$"+x.weeklyRent+"/week"} · Entry {x.entry??"Unknown"} · Shower {x.bath??"Unknown"} · Doors {x.doors??"Unknown"} · Circulation {x.circulation??"Unknown"} · Toilet {x.toilet??"Unknown"}</p>
      <button className={button} disabled={homes.length>=12} onClick={()=>{
        add(x);setQueue(queue.filter(i=>i.key!==x.key));say("Added "+x.key);
      }}>Index {x.key}</button>
    </div>)}
    {queue.length>0 && <button className={button} onClick={()=>{setQueue([]);say("");}}>Discard pending file</button>}
  </details>;
}
