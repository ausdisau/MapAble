import { createAvailabilityBodySchema } from "@/lib/validation/org-transport";

export const areas = ["Demo North", "Demo East", "Demo South"];
export const services = ["Personal care", "Community access", "Domestic assistance", "Support coordination"];
export const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const windows = ["Early 06–09", "Morning 09–12", "Afternoon 12–17", "Evening 17–22", "Overnight 22–06"];
export const needs = ["AAC", "Mobility", "Backup", "Travel"] as const;
export type Need = typeof needs[number];
export type Evidence = "Reported" | "Check" | "Unknown" | "Gap";
export type Filter = { area: string; service: string; period: string; week: string; required: Need[] };
export const initial: Filter = { area: areas[0], service: services[0], period: "All windows", week: "All days", required: [] };

type Offer = {
  name: string; regions: number[]; tasks: number[]; schedule: string[];
  facts: Record<Need, boolean | null>;
};

// Each row is a time window, Monday through Sunday. ? means missing evidence.
const offers: Offer[] = [
  { name: "Demo team A", regions: [0,1], tasks: [0,1],
    schedule: ["YY?YN??","YYYYYNN","?Y?YYNN","NNNYNNN","NNNNN??"],
    facts: { AAC:true, Mobility:true, Backup:null, Travel:true } },
  { name: "Demo team B", regions: [0,2], tasks: [0,2],
    schedule: ["?NNNYNN","NN?NYYY","YYNNYYY","YNYNYY?","NNNNNNN"],
    facts: { AAC:null, Mobility:true, Backup:true, Travel:null } },
  { name: "Demo team C", regions: [1,2], tasks: [0,1,3],
    schedule: ["NNN??NN","YY?YYNN","YYYYY??","??NNNNN","NNNNNNN"],
    facts: { AAC:true, Mobility:false, Backup:true, Travel:true } }
];

// Fictional recurring week in Sydney time. Keep roster identifiers out of map features.
export const bounds = [[360,540],[540,720],[720,1020],[1020,1320],[1320,1800]];
const conflicts = [{ team:"Demo team A", day:1, start:600, end:660 }];

export function blocked(team: string, day: number, time: number) {
  const [start,end] = bounds[time];
  return conflicts.some(b => b.team === team && b.day === day && b.start < end && b.end > start);
}

function clock(minutes:number) {
  return String(Math.floor(minutes / 60) % 24).padStart(2,"0")+":"+String(minutes % 60).padStart(2,"0");
}

// Convert positive fixtures to MapAble availability windows once. No roster API requests.
const roster = offers.flatMap(team => team.schedule.flatMap((row,time) =>
  [...row].flatMap((value,day) => value !== "Y" ? [] : [createAvailabilityBodySchema.parse({
    organisationId:"simulation", workerProfileId:team.name, timezone:"Australia/Sydney",
    dayOfWeek:days[day].toUpperCase(), startTime:clock(bounds[time][0]), endTime:clock(bounds[time][1]),
  })])
));

function scheduled(team:Offer, day:number, time:number) {
  if (blocked(team.name,day,time) || team.schedule[time][day] === "N") return "N";
  const [start,end] = bounds[time];
  return roster.some(w => w.workerProfileId === team.name && w.dayOfWeek === days[day].toUpperCase() &&
    w.startTime === clock(start) && w.endTime === clock(end)) ? "Y" : "?";
}

export function inspect(f: Filter, day: number, time: number) {
  const rows = offers.filter(o => o.regions.includes(areas.indexOf(f.area)) &&
    o.tasks.includes(services.indexOf(f.service))).map(o => {
    const window = scheduled(o,day,time);
    const facts = { ...o.facts, Travel: time === 4 ? null : o.facts.Travel };
    const failed = f.required.filter(k => facts[k] === false);
    const missing = f.required.filter(k => facts[k] == null);
    const state: Evidence = window === "N" || failed.length ? "Gap" :
      window !== "Y" ? "Unknown" : missing.length ? "Check" : "Reported";
    return { name:o.name, state, facts, window, failed, missing };
  });
  const order: Evidence[] = ["Reported","Check","Unknown","Gap"];
  const state = order.find(s => rows.some(r => r.state === s)) ?? "Unknown";
  return { day, time, state, rows, count:rows.filter(r => r.state === "Reported").length };
}

export function coverage(f: Filter) {
  return windows.flatMap((period,time) => {
    if (f.period !== "All windows" && f.period !== period) return [];
    return days.flatMap((_,day) => {
      if (f.week === "Weekdays" && day >= 5 || f.week === "Weekend" && day < 5) return [];
      return [inspect(f,day,time)];
    });
  });
}

export function delivery(scheduled: string, delivered: string) {
  const a = Number(scheduled), b = Number(delivered);
  if (!scheduled.trim() || !delivered.trim() || ![a,b].every(n => Number.isFinite(n) && n >= 0 && n <= 10000)) return null;
  return { percent: a ? Math.round(b / a * 1000) / 10 : null, difference: Number((a-b).toFixed(2)) };
}

// Use a limited vocabulary. Unrecognised text never reaches a server.
export function interpret(f: Filter, text: string) {
  const q = text.trim().toLowerCase();
  if (q === "reset") return initial;
  const next = { ...f, required:[...f.required] };
  const area = areas.find(a => q.includes(a.toLowerCase()));
  const service = services.find(a => q.includes(a.toLowerCase()));
  const period = windows.find(a => q.includes(a.split(" ")[0].toLowerCase()));
  const week = q.includes("weekend") ? "Weekend" : q.includes("weekday") ? "Weekdays" : "";
  const add = needs.filter(n => q.includes(n.toLowerCase()));
  if (!area && !service && !period && !week && !add.length) return null;
  if (area) next.area = area;
  if (service) next.service = service;
  if (period) next.period = period;
  if (week) next.week = week;
  next.required = [...new Set([...f.required,...add])];
  return next;
}
