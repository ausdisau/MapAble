import { community } from "./benchmarks";
import { districts } from "./districts";
import type { Summary } from "./verified-assessments";

export const signals=districts.map(area=>{
  const rates=community(area.id,false)!.metrics;
  return {area,need:area.need,transport:rates[2].value,housing:rates[4].value};
});
export const weights={need:40,transport:30,housing:30};
export type Weights=typeof weights;
export const factors=Object.keys(weights) as (keyof Weights)[];

// Midranks give ties the same standing without treating unlike units as additive.
export function prioritise(w:Weights) {
  const sum=factors.reduce((n,k)=>n+w[k],0);
  if(!sum || factors.some(k=>!Number.isFinite(w[k]) || w[k]<0 || w[k]>100)) return [];
  return signals.map(row=>{
    const parts=factors.map(k=>{
      const below=signals.filter(r=>r[k]<row[k]).length;
      const tied=signals.filter(r=>r[k]===row[k]).length;
      return {key:k,points:100*(below+(tied-1)/2)/(signals.length-1)*w[k]/sum};
    });
    const score=parts.reduce((n,p)=>n+p.points,0);
    return {...row,score,parts};
  }).sort((a,b)=>b.score-a.score || a.area.name.localeCompare(b.area.name));
}

export function inspected(group?:Summary) {
  if(!group || group.homes<5 || group.met+group.unmet===0) return null;
  const total=group.homes*5;
  return {low:100*group.met/total,high:100*(group.met+group.unknown)/total};
}
