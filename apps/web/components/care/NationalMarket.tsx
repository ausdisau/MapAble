"use client";

import {useId,useState} from "react";
import {Bus,Building2,BriefcaseBusiness,Download,HeartHandshake,House,MapPin} from "lucide-react";
import {advertisements,cohort,definitions,directory,domains,exportAreas,exportSda,fields,lookup,
  number,show,summary,type Area,type Domain,type Key,type Scope} from "@/lib/market/national";
import {shapes} from "@/lib/market/outlines";
import {sda} from "@/lib/market/sda";
import {sources,transportSources} from "@/lib/market/sources";
import css from "./NationalMarket.module.css";

const icons=[HeartHandshake,Bus,BriefcaseBusiness,House,Building2];
const colours=["#b6e4dd","#65bbb7","#218489","#15506b"];
const label=(a:Area)=>a.name+" · "+a.state+" "+a.id;
const sorted=[...directory].sort((a,b)=>a.id.localeCompare(b.id));
const options=directory.map(a=><option value={a.id} key={a.id}>{label(a)}</option>);
function save(text:string,file:string){
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob(["\uFEFF",text],{type:"text/csv;charset=utf-8"}));
  link.download="MapAble-"+file+"-2026-12-22.csv";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

function MapPanel({area,metric}:{area:Area;metric:Key}){
  const values=sorted.map(a=>a.values[metric]).filter((v):v is number=>typeof v==="number").sort((a,b)=>a-b);
  const [x,y]=shapes.find(s=>s[0]===area.id)!.slice(1,3) as number[];
  const fill=(id:string)=>{
    const v=lookup.get(id)!.values[metric];
    if(typeof v!=="number")return "#e0e3e9";
    if(!v)return "#fff";
    const highest=values[values.length-1];
    const step=Math.min(3,Math.floor(Math.log1p(v)/Math.log1p(highest)*4));
    return colours[step];
  };
  return <section className={css.map}>
    <div className={css.line}><h4>National distribution</h4><small>{values.length} / 548 numeric</small></div>
    <p>{definitions[metric].label} · {definitions[metric].period}</p>
    <svg viewBox="0 0 625 385" aria-hidden="true">
      {shapes.map(([id,cx,cy,path])=>path?
        <path key={id} d={path} fillRule="evenodd" fill={fill(id)} stroke="#6d8d9f" strokeWidth=".38"/>:
        <circle key={id} cx={cx} cy={cy} r=".85" fill={fill(id)}/>)}
      <circle cx={x} cy={y} r="10" stroke="white" strokeWidth="3" fill="#cd5406"/>
      <circle cx={x} cy={y} r="3.5" fill="white"/>
    </svg>
    <div className={css.legend}><span>Low</span>{colours.map(c=><i key={c} style={{background:c}}/>)}
      <span>High</span><i style={{background:"white"}}/>0<i style={{background:"#e0e3e9"}}/>No figure</div>
    <p><strong>Orange marker</strong> · {label(area)}. Colour shows magnitude on a log scale. Small areas are simplified. Use the table for exact values.</p>
  </section>;
}

function Context({area,domain}:{area:Area;domain:Domain}){
  const {state,providers,district,values:v}=area;
  const jobs=advertisements[Number(area.id[0])];
  if(domain==="Care")return <p><strong>{district?district+" service district":"Service district"}</strong> · {providers===null?"No matched total":number(providers)+" active registered providers"} in September 2026. District counts reflect agency-managed payments by participant residence. They cannot establish staffing in {area.name}.</p>;
  if(domain==="Transport")return <p><strong>{state} feed scope</strong> · {transportSources[Number(area.id[0])-1]?.[0]??"No included feed"}. {v.stops===null?"No matched scheduled pickup records. Service remains unknown.":show(v.unknown)+" of "+show(v.stops)+" stop records lack an explicit wheelchair boarding flag."} Check paths, vehicles, outages and return services separately.</p>;
  if(domain==="Employment")return <p><strong>Employer demand across {state}</strong> · {jobs===null?"No published figure here":number(jobs)+" new online job ads"} in November 2026. Jobs and Skills Australia, seasonally adjusted. Local vacancies and accommodations remain unverified.</p>;
  if(domain==="Housing")return <p><strong>Specialist housing</strong> · Open the SDA regions view to compare enrolled dwellings with participant use and eligibility. An area approval is no guarantee of an accessible vacancy.</p>;
  return <p><strong>Infrastructure demand</strong> · Core assistance needs provide planning context only. The data do not measure queues, utilisation or access to a specific site.</p>;
}

function Regional(){
  const [index,choose]=useState(sda.findIndex(x=>x[1]==="Ryde - Hunters Hill"&&x[0]==="NSW"));
  const [state,region,using,eligible,enrolled]=sda[index];
  return <section className={css.card}>
    <h3>Specialist disability accommodation</h3>
    <p>NDIA · 30 September 2026 · 330 statistical areas, level 3 (SA3) on 2016 boundaries. This selection is independent of the LGA view.</p>
    <label>Choose an SDA region<select value={index} onChange={e=>choose(Number(e.target.value))}>
      {sda.map(([s,n],i)=><option key={s+n} value={i}>{s} · {n}</option>)}
    </select></label>
    <div role="status">
      <h4>{region}, {state}</h4>
      <div className={css.numbers}>
        {[["People using SDA",show(using)],["Eligible people not using SDA",show(eligible)],["Enrolled dwellings",show(enrolled)]].map(([name,v])=>
          <div key={name}>{name}<strong>{v}</strong></div>)}
      </div>
    </div>
    <p>Eligibility without use can reflect preference, timing or other arrangements. It is not a waiting list. Dwellings can house multiple people and may already be occupied. Never subtract people from dwellings.</p>
    <button type="button" onClick={()=>save(exportSda(),"SDA-regions")}><Download size={17} aria-hidden="true"/>Export all 330 regions</button>
  </section>;
}

function Directory({metric,pick}:{metric:Key;pick:(a:Area)=>void}){
  const [search,filter]=useState("");
  const [page,go]=useState(0);
  const [order,sort]=useState("name");
  const result=directory.filter(a=>(a.name+" "+a.state+" "+a.id).toLowerCase().includes(search.trim().toLowerCase()));
  if(order!=="name")result.sort((a,b)=>{
    const x=a.values[metric],y=b.values[metric];
    return typeof x!=="number"?Number(typeof y==="number"):typeof y!=="number"?-1:order==="high"?y-x:x-y;
  });
  const start=page*10;
  return <section className={css.card}>
    <div className={css.line}>
      <h3>Explore all areas</h3>
      <button type="button" onClick={()=>save(exportAreas(sorted),"548-areas")}><Download aria-hidden="true" size={16}/>Export 548 areas</button>
    </div>
    <div className={css.controls}>
      <label>Search the list<input type="search" placeholder="Area, state or code" value={search} onChange={e=>{go(0);filter(e.target.value);}}/></label>
      <label>Order by<select value={order} onChange={e=>{go(0);sort(e.target.value);}}>
        <option value="name">Area name</option><option value="high">Highest value first</option><option value="low">Lowest value first</option>
      </select></label>
    </div>
    <p>Choose an area to update the comparison. The CSV includes all five domains. Missing cells are blank and suppressed counts retain the source threshold.</p>
    <table><thead><tr><th scope="col">Local area</th><th scope="col">{definitions[metric].label}</th></tr></thead>
      <tbody>{result.slice(start,start+10).map(a=><tr key={a.id}>
        <th scope="row"><button type="button" onClick={()=>pick(a)}>{label(a)}</button></th>
        <td>{show(a.values[metric],metric)}</td>
      </tr>)}</tbody></table>
    <div className={css.line}>
      <span role="status">{result.length?(start+1)+"–"+Math.min(start+10,result.length)+" of "+result.length:"No areas found"}</span>
      <div className={css.actions}>
        <button type="button" disabled={!page} onClick={()=>go(page-1)}>Previous</button>
        <button type="button" disabled={start+10>=result.length} onClick={()=>go(page+1)}>Next</button>
      </div>
    </div>
  </section>;
}

export function NationalMarket(){
  const [id,select]=useState("16700");
  const [other,compare]=useState("11520");
  const [scope,group]=useState<Scope>("Similar population");
  const [domain,change]=useState<Domain>("Care");
  const [metric,measure]=useState<Key>("participants");
  const [regional,toggle]=useState(false);
  const focus=useId();
  const area=lookup.get(id)!;
  const second=lookup.get(other)!;
  const peers=cohort(area,scope);
  const stats=summary(peers,metric);
  function pick(a:Area){
    if(a.id===other)compare(id);
    select(a.id);
    document.getElementById(focus)?.focus();
  }
  return <section className={css.root} aria-label="National disability market intelligence">
    <div className={css.header}>
      <div className={css.line}><span className={css.brand}><MapPin size={18} aria-hidden="true"/>MapAble Intelligence</span>
        <span>22 December 2026 · Snapshot</span></div>
      <h2>National disability markets</h2>
      <p>548 geographic areas · Supply, service use and planning indicators</p>
      <div className={css.actions}>
        <button type="button" aria-pressed={!regional} onClick={()=>toggle(false)}>Local areas</button>
        <button type="button" aria-pressed={regional} onClick={()=>toggle(true)}>SDA regions</button>
      </div>
    </div>
    {regional?<Regional/>:<>
      <div className={css.selects}>
        <label>Focus area<select id={focus} value={id} onChange={e=>pick(lookup.get(e.target.value)!)}>{options}</select></label>
        <label>Compare with<select value={other} onChange={e=>compare(e.target.value)}>
          {directory.filter(a=>a.id!==id).map(a=><option value={a.id} key={a.id}>{label(a)}</option>)}
        </select></label>
        <label>Benchmark group<select value={scope} onChange={e=>group(e.target.value as Scope)}>
          <option>Similar population</option><option>Jurisdiction</option><option>Australia</option>
        </select></label>
      </div>
      <div className={css.domains}>
        {domains.map((d,i)=>{
          const Icon=icons[i];
          return <button type="button" key={d} aria-pressed={domain===d} onClick={()=>{change(d);measure(fields[d][0]);}}>
            <Icon size={19} aria-hidden="true"/>{d}
          </button>;
        })}
      </div>
      <div className={css.feature}>
        <div className={css.card}>
          <label>Map indicator<select value={metric} onChange={e=>measure(e.target.value as Key)}>
            {fields[domain].map(k=><option key={k} value={k}>{definitions[k].label}</option>)}
          </select></label>
          <div role="status" className={css.result}>
            <strong>{show(area.values[metric],metric)}</strong>
            <h3>{area.name} · {area.state}</h3>
            <p>{definitions[metric].period}</p>
            <div className={css.numbers}>
              <div>{second.name}<strong>{show(second.values[metric],metric)}</strong></div>
              <div>Peer median<strong>{show(stats.median,metric)}</strong></div>
            </div>
            <p>{stats.n} of {peers.length} areas with numeric values. {stats.n<3?"A median requires at least three.":""}</p>
          </div>
          <p>{definitions[metric].note}</p>
        </div>
        <MapPanel metric={metric} area={area}/>
      </div>
      <section className={css.card}>
        <h3>{domain} · Supply and demand indicators</h3>
        <p>{number(area.population)} residents in {area.name} · ABS estimate, June 2025. {scope==="Similar population"?"Peers have half to twice the focus population.":scope==="Jurisdiction"?"Peers share the focus state or territory.":"Peers include all 548 areas."} Medians include the focus area when reported. Counts reflect area size.</p>
        <table className={css.compare}>
          <thead><tr><th scope="col">Indicator</th><th scope="col">{area.name}</th><th scope="col">{second.name}</th><th scope="col">Median</th></tr></thead>
          <tbody>{fields[domain].map(k=>{
            const m=definitions[k],s=summary(peers,k);
            return <tr key={k} data-active={metric===k}>
              <th scope="row"><button type="button" onClick={()=>measure(k)} aria-pressed={metric===k}>{m.label}</button>
              <small>{m.kind} · {m.period}</small></th>
              <td>{show(area.values[k],k)}</td><td>{show(second.values[k],k)}</td>
              <td>{show(s.median,k)}<small>{s.n} / {peers.length}</small></td>
            </tr>;
          })}</tbody>
        </table>
        <div className={css.note}><Context area={area} domain={domain}/></div>
        <p>These indicators use different dates and units. They cannot be subtracted to estimate shortages. Unavailable means missing or unmatched. Zero refers to the counted records only.</p>
      </section>
      <Directory key={metric} metric={metric} pick={pick}/>
    </>}
    <details className={css.card}>
      <summary>Sources, coverage and interpretation</summary>
      <p>The register uses 548 geographic areas in the ABS 2026 classification. The map is illustrative. Some small areas appear as points. Each indicator retains its source geography. Nominal code or name matches do not imply identical boundaries.</p>
      <p>The 2021 Census data are historical. We link Moreland to Merri-bek and omit the East Arnhem split, Palmerston and Unincorporated NT from earlier geographic series. We do not allocate district or regional totals to individual LGAs. NDIA values below 11 remain suppressed.</p>
      <p>Supply measures describe records, employers or approvals. Demand indicators include observed use and historical population measures. None confirm a service is suitable, staffed or bookable. Medians give each reporting area equal weight.</p>
      <p>Derived from Australian Bureau of Statistics data, © Commonwealth of Australia. ABS data used with permission from the Australian Bureau of Statistics. © National Disability Insurance Scheme Agency 2013. NDIA and ABS data were filtered and aggregated under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. AIHW MyHospitals data were grouped by coordinates. Jobs and Skills Australia state figures are rounded and seasonally adjusted.</p>
      <ul>{sources.map(([name,url])=><li key={name}><a href={url}>{name}</a></li>)}</ul>
      <h4>Scheduled transport sources</h4>
      <p>Selected feeds only. Ordinary pickup on 22 December 2026, grouped by stop ID and coordinates in the publishing jurisdiction. Missing feeds, cross-border services, holiday patterns and platform duplicates limit comparisons. Do not infer step-free routes or actual operations.</p>
      <ul>{transportSources.map(([name,url,licence])=><li key={name}><a href={url}>{name}</a> · {licence}</li>)}</ul>
    </details>
  </section>;
}
