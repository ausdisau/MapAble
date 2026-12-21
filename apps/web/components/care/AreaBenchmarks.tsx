"use client";

import { useState, useId } from "react";
import { ChartNoAxesColumn, Download, MapPin, Search, ChevronLeft, ChevronRight } from "lucide-react";
import {
  areas, benchmark, comparePair, type Area, csv, display, groups, localGroups, measures, nationalGroups, pilot, quickUrl,
  type Group, type Report,
} from "@/lib/social/area-benchmarks";
import { sourceG18 } from "@/lib/social/g18-2021";
import css from "./AreaBenchmarks.module.css";

const number=(n:number)=>n.toLocaleString("en-AU");
const pageSize=10;
function download(report:Report){
  const link=document.createElement("a");
  const url=URL.createObjectURL(new Blob(["\uFEFF",csv(report)],{type:"text/csv;charset=utf-8"}));
  link.href=url;
  link.download="MapAble-2021-"+report.area.id+"-"+report.metric+"-"+report.group+".csv";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

function Distribution({report}:{report:Report}){
  const {area,rows,metric,q1,q3,reference}=report;
  const values=rows.map(r=>r.value);
  const low=Math.min(...values,reference??Infinity);
  const high=Math.max(...values,reference??0);
  const count=rows.length>20?32:10;
  const bins=Array<number>(count).fill(0);
  const pos=(x:number)=>high===low ? 0.5 : (x-low)/(high-low);
  const bucket=(x:number)=>Math.min(count-1,Math.floor(pos(x)*count));
  for(const x of values) bins[bucket(x)]++;
  const max=Math.max(...bins);
  const below=values.filter(v=>v<area.value).length;
  const above=values.filter(v=>v>area.value).length;
  return <div className={css.box}>
    <h3>Distribution across {rows.length} {rows.length===1?"area":"areas"}</h3>
    {q1===null?<p>At least three areas are needed. Try the Australian LGA median.</p>:<>
      <div className={css.key}><span>{area.name} interval</span><span>Benchmark</span></div>
      <div aria-hidden="true" className={css.plot}>
        {bins.map((n,i)=><div key={i} data-focus={i===bucket(area.value)} style={{height:n?Math.max(3,n/max*100)+"%":0}}/>)}
        {reference!==null && <i style={{left:pos(reference)*100+"%"}}/>}
      </div>
      <div className={css.axis}><span>{display(low,metric)}</span><span>{display(high,metric)}</span></div>
      <p>The tallest bar represents {max} {max===1?'area':'areas'}. The middle 50% span <strong>{display(q1,metric)} to {display(q3,metric)}</strong>.</p>
      <p>{below} below {area.name} · {rows.length-above-below} equal including {area.name} · {above} above</p>
    </>}
  </div>;
}

function Explorer({report,select}:{report:Report;select:(id:string)=>void}){
  const [query,search]=useState("");
  const [order,sort]=useState("near");
  const [page,move]=useState(0);
  const {area,rows,metric,reference}=report;
  const found=rows.filter(a=>(a.name+" "+a.state+" "+a.id).toLowerCase().includes(query.trim().toLowerCase()));
  const distance=(v:number)=>Math.abs(v-area.value);
  if(order!=="az") found.sort((a,b)=>order==="high"?b.value-a.value:
    order==="low"?a.value-b.value:distance(a.value)-distance(b.value));
  const start=page*pageSize;
  const end=Math.min(start+pageSize,found.length);
  return <div className={css.box}>
    <div className={css.line}>
      <h3>Explore areas</h3>
      <div className={css.actions}>
        <label className={css.find}><Search aria-hidden="true" size={18}/>
          <input type="search" aria-label="Find area, state or code" placeholder="Area, state or code" value={query}
            onChange={e=>{search(e.target.value);move(0);}}/>
        </label>
        <select aria-label="Order areas" value={order} onChange={e=>{sort(e.target.value);move(0);}}>
          <option value="near">Closest value first</option><option value="az">Area name</option>
          <option value="high">Highest value first</option><option value="low">Lowest value first</option>
        </select>
      </div>
    </div>
    <p>Choose a name to focus that area. Search filters this list only. Export includes all {rows.length} areas in the comparison.</p>
    <table className={css.exploreTable} aria-label={measures[metric].label+" in 2021"}>
      <thead><tr><th scope="col">Local area</th><th scope="col">Value</th><th scope="col">Gap</th><th scope="col">Residents</th></tr></thead>
      <tbody>{found.slice(start,end).map(r=><tr key={r.id} data-focus={area.id===r.id}>
        <th scope="row"><button type="button" aria-pressed={r.id===area.id} onClick={()=>select(r.id)}>{r.name} <small>{r.state} · {r.id}</small></button></th>
        <td>{display(r.value,metric)}</td><td>{display(reference===null?null:r.value-reference,metric,true)}</td><td>{number(r.total)}</td>
      </tr>)}</tbody>
    </table>
    <div className={css.line}>
      <span role="status">{found.length?number(start+1)+"–"+number(end)+" of "+found.length:"No matching areas. Try another name or code."}</span>
      <div className={css.actions}>
        <button type="button" aria-label="Previous page" disabled={!page} onClick={()=>move(page-1)}><ChevronLeft aria-hidden="true" size={18}/></button>
        <button type="button" aria-label="Next page" disabled={end===found.length} onClick={()=>move(page+1)}><ChevronRight aria-hidden="true" size={18}/></button>
      </div>
    </div>
  </div>;
}

function Pair({area}:{area:Area}){
  const [otherId,setOther]=useState("11520");
  const second=areas.find(a=>a.id===(otherId===area.id?(area.id==="16700"?"11520":"16700"):otherId))!;
  const rows=comparePair(area.id,second.id);
  const shared=rows.filter(row=>row.gap!==null).length;
  return <details className={css.box}>
    <summary>Compare two areas · {area.name} and {second.name}</summary>
    <label className={css.pair}>Compare {area.name} with
      <select value={second.id} onChange={e=>setOther(e.target.value)}>
        {areas.filter(a=>a.id!==area.id).map(a=><option key={a.id} value={a.id}>{a.name} · {a.state} · {a.id}</option>)}
      </select>
    </label>
    <p role="status">{shared} shared indicators. The gap is {area.name} minus {second.name}. The six QuickStats measures cover only the ten Sydney pilot areas.</p>
    <table className={css.pairTable} aria-label="Two area comparison in 2021">
      <thead><tr><th scope="col">Indicator</th><th scope="col">{area.name} ({area.state})</th><th scope="col">{second.name} ({second.state})</th><th scope="col">Gap</th></tr></thead>
      <tbody>{rows.map(({label,a,b,gap},i)=><tr key={label}>
        <th scope="row">{label}</th><td>{display(a,i)}</td><td>{display(b,i)}</td><td>{display(gap,i,true)}</td>
      </tr>)}</tbody>
    </table>
    <p>Check the 2021 QuickStats for <a href={quickUrl(area.id)}>{area.name}</a> or <a href={quickUrl(second.id)}>{second.name}</a>. Unavailable values are excluded from comparisons.</p>
  </details>;
}

export function AreaBenchmarks(){
  const focusId=useId();
  const [id,select]=useState("16700");
  const [metric,measure]=useState(0);
  const [group,compare]=useState<Group>("all");
  const local=metric>=2;
  const options=local?pilot:areas;
  const report=benchmark(id,metric,group);
  const {area,reference,delta,rows}=report;
  const [notice,announce]=useState("");
  function changeScope(sydney:boolean){
    if(local===sydney) return;
    const reset=sydney&&!pilot.some(a=>a.id===id);
    if(reset) select("16700");
    announce(reset?"The pilot has no local figures for "+area.name+". Showing Ryde.":"");
    measure(sydney?6:0);
    compare(sydney?"pilot":"all");
  }
  return <section aria-label="Community benchmarks" className={css.root}>
    <div className={css.line}>
      <div>
        <div className={css.tag}><ChartNoAxesColumn size={19} aria-hidden="true"/> MapAble Intelligence</div>
        <h2>Community benchmarks</h2>
      </div>
      <button type="button" className={css.download} onClick={()=>download(report)}><Download size={18} aria-hidden="true"/>Export CSV</button>
    </div>
    <div className={css.line}>
      <div className={css.switcher}>
        <button type="button" aria-pressed={!local} onClick={()=>changeScope(false)}>Australia · {areas.length} areas</button>
        <button type="button" aria-pressed={local} onClick={()=>changeScope(true)}>Sydney pilot · {pilot.length} areas</button>
      </div>
      <span>ABS Census 2021 · 2021 boundaries</span>
    </div>
    <div className={css.controls}>
      <label>Focus area<select id={focusId} value={id} onChange={e=>{select(e.target.value);announce("");}}>
        {options.map(a=><option key={a.id} value={a.id}>{a.name} · {a.state} · {a.id}</option>)}
      </select></label>
      <label>Indicator<select value={metric} onChange={e=>measure(Number(e.target.value))}>
        {measures.map((m,i)=>(i>=2)===local?<option key={i} value={i}>{m.label}</option>:null)}
      </select></label>
      <label>Compare against<select value={group} onChange={e=>compare(e.target.value as Group)}>
        {Object.entries(local?localGroups:nationalGroups).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select></label>
    </div>
    {notice&&<p role="status">{notice}</p>}
    <div className={css.cards} role="status" aria-atomic="true">
      <div><span><MapPin aria-hidden="true" size={18}/> {area.name}, {area.state}</span>
        <b>{display(area.value,metric)}</b>{measures[metric].label}</div>
      <div><span>{groups[group]}</span><b>{display(reference,metric)}</b>
        {report.published?"ABS QuickStats · 2021":(group==="region"?report.region+" · ":"")+rows.length+" areas including "+area.name}</div>
      <div><span>Gap to benchmark</span><b>{display(delta,metric,true)}</b>
        {delta===null?"Fewer than three areas":metric===7?"Australian dollars per week":"pp = percentage points"}</div>
    </div>
    <div className={css.detail}>
      <Distribution report={report}/>
      <div className={css.box}>
        <h3>Reading the figures</h3>
        <p>{measures[metric].note}</p>
        {local?<p>Only the ten pilot areas appear in the chart and list. {report.published?"The reference is the ABS figure for the entire jurisdiction.":"Each area carries equal weight."}</p>:
          <p>Of {number(area.total)} residents in {area.name}, <strong>{number(area.need)}</strong> reported needing assistance. The response was unstated for {number(area.unstated)} ({display(100*area.unstated/area.total,1)}).</p>}
        {group==="similar"&&<p>Population between half and twice that of {area.name}.</p>}
        {!local&&(area.total<1000||area.unstated/area.total>=.2)&&<p><strong>Use caution.</strong> Fewer than 1,000 residents or at least 20% unstated.</p>}
        <a href={local?quickUrl(area.id):sourceG18}>{local?"Open "+area.name+" QuickStats":"Download ABS G18 source (CSV)"}</a>
      </div>
    </div>
    <Pair area={area}/>
    <Explorer key={id+group+metric} report={report} select={key=>{select(key);announce("");document.getElementById(focusId)?.focus();}}/>
    <details className={css.box}>
      <summary>Methods, coverage and sources</summary>
      <p>National data cover 547 geographic areas including unincorporated areas. We removed 18 non-geographic records. The 2021 boundaries differ from current boundaries. OT means Other Territories.</p>
      <p>Each area counts once for the median and quartiles. Quartiles use linear interpolation. The selected area is included. Differences use unrounded values. Areas with similar populations may have very different ages, services and remoteness.</p>
      <p>Small counts are subject to Census perturbation. Figures describe community conditions in 2021. They cannot verify current vacancies, personal suitability, available workers or accessible travel. Higher values have no automatic positive or negative rating.</p>
      <p>Australian Bureau of Statistics · Census 2021 · <a href={sourceG18}>G18 v1.0.0</a> saved 28 November 2026 UTC and <a href={quickUrl("16700")}>QuickStats</a> checked 22 December 2026. Reorganised with calculated shares and benchmark gaps. © Commonwealth of Australia · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</p>
    </details>
  </section>;
}
