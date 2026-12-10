import { statuses } from "../public/statuses.mjs";

const specs = {
  comparison:['title','local','neighbourhood'],
  workflow:['title','detail','exception'],
  decisions:['title','scope','status','owner','detail','evidence'],
  actions:['title','scope','status','owner','detail','evidence'],
  risks:['title','scope','status','owner','detail','evidence'],
  integration:['title','owner','local','neighbourhood','status','evidence'],
  baseline:['title','reference','date','detail','url']
};
const compact = new Set(['title','scope','status','owner','reference','date','url']);
const scopes = ['Local','Neighbourhood','Both'];
const maxBytes = 230_000;

function validRows(rows,type,required=[]) {
  if(!Array.isArray(rows)||rows.length>150) return false;
  const requiredKeys=specs[type];
  const ids=new Set();
  for(const row of rows){
    if(!row||typeof row!=='object'||typeof row.id!=='string'||!/^[a-zA-Z0-9-]{1,64}$/.test(row.id)||ids.has(row.id)) return false;
    if(Object.keys(row).some(key=>!requiredKeys.includes(key)&&key!=='id'&&key!=='updated')) return false;
    if(!requiredKeys.every(key=>typeof row[key]==='string'&&row[key].trim()&&row[key].length<=(compact.has(key)?250:3000))) return false;
    if('updated' in row && (typeof row.updated!=='string'||!Number.isFinite(Date.parse(row.updated)))) return false;
    if('scope' in row&&!scopes.includes(row.scope)) return false;
    if(statuses[type]&&!statuses[type].includes(row.status)) return false;
    if(type==='baseline'){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||!Number.isFinite(Date.parse(row.date))) return false;
      try { if(new URL(row.url).protocol!=='https:') return false; } catch { return false; }
    }
    ids.add(row.id);
  }
  return required.every(row=>ids.has(row.id));
}

export function validDocument(doc, seed) {
  return doc && typeof doc==='object' && Object.keys(doc).length===7 &&
    validRows(doc.comparison,'comparison',seed.comparison) &&
    doc.workflows && Object.keys(doc.workflows).length===2 &&
    validRows(doc.workflows.local,'workflow',seed.workflows.local) &&
    validRows(doc.workflows.neighbourhood,'workflow',seed.workflows.neighbourhood) &&
    validRows(doc.decisions,'decisions') && validRows(doc.actions,'actions') &&
    validRows(doc.risks,'risks') && validRows(doc.integration,'integration') && validRows(doc.baseline,'baseline');
}

export async function readInput(request) {
  const reader = request.body?.getReader();
  if(!reader) return null;
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  while(true){
    const {done,value} = await reader.read();
    if(done) return JSON.parse(body + decoder.decode());
    bytes += value.byteLength;
    if(bytes > maxBytes){
      await reader.cancel();
      return null;
    }
    body += decoder.decode(value,{stream:true});
  }
}

