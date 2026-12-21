export const sources = {
  census:"https://www.abs.gov.au/census/find-census-data/quickstats/2021/LGA16700",
  directory:"https://dataresearch.ndis.gov.au/datasets/participant-datasets",
  participants:"https://dataresearch.ndis.gov.au/media/4237/download?attachment=",
  board:"https://opendata.transport.nsw.gov.au/dataset/trip-planner-apis",
};

function plain(s:string) {
  return s.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/\s+/g," ").trim();
}
function count(s:string) {
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s) && Number.isSafeInteger(Number(s.replace(/,/g,""))) ?
    Number(s.replace(/,/g,"")) : null;
}

export function census(html:string) {
  if (!/Ryde/i.test(html) || !/2021/.test(html)) return null;
  const rows = Array.from(html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi),r=>
    Array.from(r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi),c=>plain(c[1])));
  function first(pattern:RegExp) {
    const matches = rows.filter(row=>pattern.test(row[0] ?? ""));
    return matches.length===1 ? count((matches[0][1] ?? "").replace(/^\$/,"")) : null;
  }
  const rent = plain(html).match(/Median weekly rent\s*(?:\(b\)\s*)?\$([0-9,]+)/i);
  return {rent:rent ? count(rent[1]) : first(/^Median weekly rent\b/i),partTime:first(/^Worked part[- ]time$/i)};
}

// Fail closed if the release changes, the LGA is ambiguous or a value is suppressed.
export function release(html:string) {
  const region = plain(html).split("Participants by Local Government Areas").pop() ?? "";
  return region.slice(0,650).includes("30 September 2026") && html.includes("/media/4237/download");
}

function cells(line:string) {
  const out:string[]=[];
  let cell="", quoted=false;
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(c==='"'){
      if(quoted && line[i+1]==='"'){cell+='"';i++;}
      else quoted=!quoted;
    } else if(c==="," && !quoted){out.push(cell.trim());cell="";}
    else cell+=c;
  }
  if(quoted) throw new Error("Unsupported CSV row");
  return [...out,cell.trim()];
}

export function participants(csv:string, council="Ryde") {
  const lines=csv.trim().split(/\r?\n/);
  const header=cells(lines.shift() ?? "").map(x=>x.toLowerCase().replace(/[^a-z0-9]/g,""));
  const index=(names:string[])=>header.findIndex(x=>names.includes(x));
  const area=index(["lga","lganame","localgovernmentarea","lgadesc","lganm"]);
  const state=index(["state","stateterritory","statecd","statename"]);
  const total=index(["participants","participantcount","numberofparticipants","activeparticipants","activeparticipantcount","participantnumbers","prtcpntcnt","prtcpntcount"]);
  const date=index(["date","reportdate","asatdate","quarter","rptdt","rptdate"]);
  if(Math.min(area,state,total)<0) return null;
  const rows=lines.map(cells).filter(r=>r.length===header.length &&
    /^(NSW|New South Wales)$/i.test(r[state]) && r[area].replace(/\s+\((C|A|S|M)\)$/i,"").toLowerCase()===council.toLowerCase() &&
    (date<0 || /^(30\/09\/2026|2026-09-30|30-SEP-26|2026Q3|Sep-26)$/i.test(r[date])));
  return rows.length===1 ? count(rows[0][total]) : null;
}

export function nextDeparture(data:unknown, now:number) {
  if(!data || typeof data!=="object" || !("stopEvents" in data) || !Array.isArray(data.stopEvents)) return null;
  const results=data.stopEvents.flatMap(e=>{
    if(!e || e.isCancelled || e.cancelled || e.properties?.cancelled) return [];
    const stamp=e.departureTimeEstimated ?? e.departureTimePlanned;
    if(typeof stamp!=="string" || !/(Z|[+-]\d\d:\d\d)$/.test(stamp)) return [];
    const at=Date.parse(stamp);
    return at>=now && at<=now+86400000 ? [{at,estimated:Boolean(e.departureTimeEstimated)}] : [];
  });
  return results.sort((a,b)=>a.at-b.at)[0] ?? null;
}
