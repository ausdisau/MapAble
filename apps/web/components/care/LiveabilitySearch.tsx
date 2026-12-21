"use client";

import { useRef, useState } from "react";
import { days, windows } from "@/lib/care/shift-preview";
import type { SampleTransit } from "@/lib/care/shift-overlay";
import { compareSites } from "@/lib/care/shift-overlay";
import { compareAreas } from "@/lib/social/compare-areas";
import { labels } from "@/lib/social/liveability";
import type { Opportunities } from "@/lib/social/sample-opportunities";
import { localTurn, propose, type SearchState } from "@/lib/social/search-plan";
import { intentSchema } from "@/lib/social/search-intent";
import {
  mapablePublicCardClass as card, mapablePublicPrimaryButtonClass as primary,
  mapablePublicSecondaryButtonClass as secondary,
} from "@/lib/marketing/public-page-styles";

function summary(s:SearchState) {
  const {filter:f,priorities:p} = s;
  return [
    f.area, f.service, f.week, days[s.day], windows[s.time],
    "Care requirements — "+(f.required.join(", ") || "none"),
    "Rent up to $"+p.rent+"/week · stop within "+p.radius+" m · commute up to "+p.minutes+" min",
    "Essentials — "+(p.essential.map(k=>labels[k]).join(", ") || "none")+
      (f.required.length?" · shift required by care filters":""),
  ].join(" · ");
}

export function LiveabilitySearch({state,enabled,transit,jobs,apply,shortcut,answer,clearAnswer}:{
  state:SearchState; enabled:boolean; transit:SampleTransit; jobs:Opportunities;
  apply:(s:SearchState)=>void; shortcut:(text:string)=>void; answer:string; clearAnswer:()=>void;
}) {
  const [text,setText] = useState("");
  const [pending,setPending] = useState<{base:string;next:SearchState}|null>(null);
  const [notice,say] = useState("");
  const [busy,setBusy] = useState(false);
  const [history,remember] = useState<string[]>([]);
  const request = useRef<AbortController|null>(null);
  const key = JSON.stringify(state);
  const next = pending?.base===key ? pending.next : null;
  const rows = next && compareAreas(compareSites(next.filter,next.day,next.time,transit,next.priorities.radius),
    jobs,next.priorities,next.filter.required.length>0);
  function clear() {
    request.current?.abort();
    request.current=null;
    setBusy(false); setPending(null); setText(""); remember([]); say(""); clearAnswer();
  }
  async function search(ai:boolean) {
    if (!text.trim() || busy || (ai && !enabled)) return;
    setPending(null);
    clearAnswer();
    const controller = new AbortController();
    request.current=controller;
    setBusy(true);
    say(ai?"Interpreting your example…":"Checking local keywords…");
    try {
      let turn:ReturnType<typeof localTurn>;
      if (ai) {
        const res = await fetch("/api/care/liveability-search",{
          method:"POST", signal:controller.signal, headers:{"Content-Type":"application/json"},
          body:JSON.stringify({message:text.trim(),consent:true}),
        });
        if (!res.ok) throw new Error();
        turn = intentSchema.parse(await res.json());
      } else {
        turn = localTurn(state.filter,text);
      }
      if (controller.signal.aborted) return;
      const proposed = turn && propose(state,turn);
      if (!proposed) {
        say("I need a clearer example. Try one day, one time band and the limits shown below. Use manual controls to remove requirements.");
        return;
      }
      setPending({base:key,next:proposed});
      say("Review the full proposal. Only recognised terms are shown. Nothing has changed yet.");
    } catch {
      if (!controller.signal.aborted) say("Search unavailable. Use local keywords or the manual controls. No settings changed.");
    } finally {
      if (controller===request.current) { request.current=null; setBusy(false); }
    }
  }
  return <section className={card+" space-y-3"} aria-label="Liveability search">
    <h2 className="text-2xl">Search care, transport, work and housing</h2>
    <p>Start with a fictional example or refine the current comparison. Each new message builds on applied settings only.</p>
    <p className="text-sm">Current search · {summary(state)}</p>
    {history.length>0 && <details><summary className="min-h-11 cursor-pointer">Recent applied searches</summary>
      <ol>{history.map((h,i)=><li className="mb-2" key={i}>{h}</li>)}</ol></details>}
    <div className="flex flex-wrap gap-2">
      {["Monday morning personal care, step-free home, rent 600, radius 500, minutes 45","Weekend morning in Demo East with AAC","Also require remote work"].map(q=>
        <button key={q} className="min-h-11 rounded-xl border border-slate-400 px-3 text-left" disabled={busy}
          onClick={()=>{setPending(null);setText(q);say("");}}>{q}</button>)}
    </div>
    <label className="block font-semibold">Your message · fictional details only
      <textarea className="mt-1 w-full rounded-xl border border-slate-500 bg-white p-3" autoComplete="off" maxLength={400}
        rows={2} disabled={busy} value={text} onChange={e=>{setText(e.target.value);setPending(null);say("");}}/>
    </label>
    <p className="text-sm">Local keywords stay in this browser. {enabled?
      "Send to OpenAI shares this message only for interpretation. Leave out names, addresses, health details and documents.":
      "AI search is off. Try the example keywords or adjust the filters."}</p>
    <div className="flex flex-wrap gap-2">
      <button className={secondary} disabled={busy||!text.trim()} onClick={()=>search(false)}>Preview locally</button>
      {enabled && <button className={primary} disabled={busy||!text.trim()} onClick={()=>search(true)}>Send to OpenAI for preview</button>}
      <button className={secondary} onClick={clear}>{busy?"Cancel request":"Clear conversation"}</button>
    </div>
    <p role="status">{pending && !next?"Settings changed. Preview your message again.":notice}</p>
    {next && rows && <div className="space-y-3 rounded-xl bg-mapable-surface p-4">
      <h3 className="text-xl font-bold">Proposed search</h3>
      <p>{summary(next)}</p>
      <div className="grid gap-3 lg:grid-cols-3">
        {rows.map(r=><article key={r.area} className="rounded-xl bg-white p-3">
          <h4 className="font-bold">{r.area} · {r.result.status}</h4>
          <p>{r.slot.state} care · {r.travel}</p>
          <p>Entry {r.facts.entry} · Shower {r.facts.bath} · Rent {r.facts.rent}</p>
          <p>{r.job?.title ?? "Unknown role"} · Commute {r.facts.commute} · Remote {r.facts.remote}</p>
          {r.result.failed.length>0 && <p>Unmet — {r.result.failed.map(k=>labels[k]).join(", ")}</p>}
          {r.result.missing.length>0 && <p>Verify — {r.result.missing.map(k=>labels[k]).join(", ")}</p>}
        </article>)}
      </div>
      <p>Applying updates this page and returns to Grid. It clears any unsent enquiry draft.</p>
      <div className="flex flex-wrap gap-2">
        <button className={primary} onClick={()=>{
          remember([...history.slice(-3),summary(next)]);
          apply(next); setText(""); setPending(null); say("Applied to the grid and area comparison. Add another requirement or review results below.");
        }}>Apply to comparison</button>
        <button className={secondary} onClick={()=>{setPending(null);say("Discarded. Your settings are unchanged.");}}>Discard</button>
      </div>
    </div>}
    <div className="flex flex-wrap gap-2">{["Find gaps","Compare areas","Check travel","Check backup"].map(q=>
      <button key={q} className={secondary} disabled={busy} onClick={()=>{setPending(null);say("");shortcut(q);}}>{q}</button>)}</div>
    <p role="status" className="whitespace-pre-line">{answer}</p>
  </section>;
}
