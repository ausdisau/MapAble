import { coverage, days, interpret, type Filter } from "@/lib/care/shift-preview";
import { labels, type Priorities } from "./liveability";
import { limits, unchanged, type Intent } from "./search-intent";

export type SearchState = {filter:Filter; priorities:Priorities; day:number; time:number};

export function propose(base:SearchState, turn:Intent) {
  if (turn.action!=="compare") return null;
  const {filter:f,priorities:p} = base;
  const day = turn.day ? days.indexOf(turn.day) : base.day;
  const group = day>=5 ? "Weekend" : "Weekdays";
  if (turn.day && turn.week && group!==turn.week) return null;
  const filter:Filter = {
    area:turn.area ?? f.area, service:turn.service ?? f.service,
    period:turn.period ?? f.period,
    week:turn.week ?? (turn.day && f.week!=="All days" ? group : f.week),
    required:Array.from(new Set([...f.required,...turn.addNeeds])),
  };
  const priorities:Priorities = {
    ...p, essential:Array.from(new Set([...p.essential,...turn.addEssentials])),
    rent:Number(turn.rent ?? p.rent), radius:Number(turn.radius ?? p.radius),
    minutes:Number(turn.minutes ?? p.minutes),
  };
  const slots = coverage(filter);
  const slot = slots.find(s=>s.day===day && s.time===base.time) ??
    slots.find(s=>s.day===day) ?? slots.find(s=>s.time===base.time) ?? slots[0];
  if (!slot) return null;
  return {filter,priorities,day:slot.day,time:slot.time};
}

// Local shortcuts never call an AI service. Review even partial keyword matches.
export function localTurn(f:Filter, raw:string):Intent | null {
  const q = raw.trim().toLowerCase();
  if (q==="compare areas") return unchanged;
  if (/\b(no|not|without|except|remove|reset|avoid|under|over|less|more)\b/.test(q)) return null;
  const next = interpret(f,q);
  const addEssentials = (Object.keys(labels) as Array<keyof typeof labels>).filter(k=>q.includes(labels[k].toLowerCase()));
  if (/\bremote\b/.test(q)) addEssentials.push("remote");
  if (/\bstep-free home\b/.test(q)) addEssentials.push("entry");
  const day = days.find(d=>q.includes(d.toLowerCase())) ?? null;
  const result:Intent = {...unchanged,day,addEssentials};
  let numbers = 0;
  for (const key of ["rent","minutes","radius"] as const) {
    const match = q.match(new RegExp("\\b"+key+" +([0-9]+)\\b"));
    if (!match) continue;
    if (!limits[key].includes(Number(match[1]))) return null;
    result[key] = match[1];
    result.addEssentials.push(key==="rent"?"rent":key==="minutes"?"commute":"stop");
    numbers++;
  }
  if ((q.match(/[0-9]+/g)?.length ?? 0)!==numbers) return null;
  if (!next && !addEssentials.length && !day) return null;
  return next ? {...result,area:next.area,service:next.service,
    period:next.period==="All windows"?null:next.period,
    week:q.includes("weekend")?"Weekend":q.includes("weekday")?"Weekdays":null,
    addNeeds:next.required} : result;
}
