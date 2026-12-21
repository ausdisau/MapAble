import { criteria,type Evidence } from "./liveability";
import type { Evaluated } from "./benchmarks";
import { extraChecks } from "./access-index";

const features=[...criteria,...Object.keys(extraChecks) as (keyof typeof extraChecks)[]];
export type Feature=typeof features[number];
export const fieldCount=features.length;
export type IndexedHome={
  id:number; council:string; rent:number|null; signature:string;
  met:Feature[]; unknown:Feature[]; unmet:Feature[];
};
export type PropertyIndex={
  docs:ReadonlyMap<number,IndexedHome>;
  postings:ReadonlyMap<Feature,ReadonlySet<number>>;
};

function describe({home,facts}:Evaluated):IndexedHome|null {
  const rent=/^\d{1,5}$/.test(home.rent)?Number(home.rent):null;
  const met:Feature[]=[],unknown:Feature[]=[],unmet:Feature[]=[];
  for(const key of features){
    const value:Evidence=key==="doors"||key==="toilet"||key==="circulation" ?
      home.physical?.[key]??"Unknown" : facts[key];
    if(value==="Met") met.push(key);
    else if(value==="Unmet") unmet.push(key);
    else unknown.push(key);
  }
  if(!met.length && !unmet.length) return null;
  return {id:home.id,council:home.council,rent,met,unknown,unmet,
    signature:JSON.stringify([home.council,rent,met,unmet])};
}

// Reconcile a complete session snapshot. Copy only changed posting lists.
// Scoring and essential gates always come from the current evaluated rows.
export function reconcile(previous:PropertyIndex|undefined,rows:Evaluated[]):PropertyIndex {
  const docs=new Map(previous?.docs);
  const postings=new Map(previous?.postings);
  const touched=new Map<Feature,Set<number>>();
  const seen=new Set<number>();
  function edit(key:Feature){
    let bucket=touched.get(key);
    if(!bucket){
      bucket=new Set(postings.get(key));
      touched.set(key,bucket);
      postings.set(key,bucket);
    }
    return bucket;
  }
  function remove(id:number) {
    for(const key of docs.get(id)?.met??[]) edit(key).delete(id);
    docs.delete(id);
  }
  for(const row of rows){
    const id=row.home.id;
    if(seen.has(id)) throw new Error("Duplicate session home ID");
    seen.add(id);
    const next=describe(row);
    if(next?.signature===docs.get(id)?.signature) continue;
    remove(id);
    if(next){
      docs.set(id,next);
      for(const key of next.met) edit(key).add(id);
    }
  }
  for(const id of docs.keys()) if(!seen.has(id)) remove(id);
  return {docs,postings};
}

export function matches(index:PropertyIndex,id:number,maximum:number|null,must:Feature[]) {
  const doc=index.docs.get(id);
  return Boolean(doc && (maximum===null || (doc.rent!==null && doc.rent<=maximum)) &&
    must.every(key=>index.postings.get(key)?.has(id)));
}
