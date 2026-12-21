import { readFileSync } from "node:fs";
import { preview } from "./preview.mjs";
function verify(preview,catalog){
 const session={enabled:true,invited:true,consent:true,tenant:"demo",revoked:false,scopes:["access:read","transport:read"],expiresAt:Date.now()+60000};
 const access={id:"access_find"};
 let checks=0;
 const check=ok=>{if(!ok)throw Error("Failed check "+(checks+1));checks++};
 for(const id of ["access_find","transport_advisory"]){
 const result=preview(catalog,session,{id});
 check(result.mode==="synthetic" && catalog.requiredOutput.every(k=>Object.hasOwn(result,k)) && result.summary.includes("unknown"));
 }
 for(const patch of [{enabled:false},{invited:false},{consent:false},{tenant:"other"},{revoked:true},{expiresAt:0},{expiresAt:null},{scopes:[]},{scopes:["transport:read"]}]){
 check(preview(catalog,{...session,...patch},access).mode==="unavailable");
 }
 for(const req of [null,{}, {id:"housing_match"},{id:"jobs_find"},{id:"pay"},{id:"__proto__"},{...access,tenant:"demo"},{...access,address:"example"}])check(preview(catalog,session,req).mode==="unavailable");
 for(const patch of [{defaultEnabled:true},{execution:"write"},{capabilities:[]},{capabilities:catalog.capabilities.concat(catalog.capabilities)}])check(preview({...catalog,...patch},session,access).mode==="unavailable");
 return checks;
}
const catalog=JSON.parse(readFileSync(new URL("./catalog.json",import.meta.url),"utf8"));
console.log(verify(preview,catalog),"checks passed");
