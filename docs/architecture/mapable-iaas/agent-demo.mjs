// Run from the review checkout with apps/web dependencies installed.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { preview } from "./preview.mjs";

const root = new URL("../../../",import.meta.url);
const fromWeb = createRequire(new URL("apps/web/package.json",root));
const read = path => readFileSync(new URL(path,root),"utf8");
const catalog = JSON.parse(read("docs/architecture/mapable-iaas/catalog.json"));
const skill = read("skills/mapable-intelligence/SKILL.md").replace(/^---[\s\S]*?\n---\s*/,"");
const demo = {enabled:true,invited:true,consent:true,tenant:"demo",revoked:false,
  scopes:["access:read","transport:read"],expiresAt:Date.now()+60000};
const evidence = preview(catalog,demo,{id:"access_find"});
if (evidence.mode!=="synthetic") throw Error("Preview disabled");
if (process.env.MAPABLE_DEMO_API !== "1") {
  console.log(JSON.stringify(evidence,null,2));
} else {
  if(!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL) throw Error("Missing API key or model");
  const {Agent,Runner,tool}=await import(pathToFileURL(fromWeb.resolve("@openai/agents")).href);
  const {z}=fromWeb("zod");
  let called=false;
  const lookup=tool({
    name:"mapable_preview",
    description:"Return one fictional access or transport example. No live searches.",
    parameters:z.object({id:z.enum(["access_find","transport_advisory"])}),
    async execute(input) {
      const value=preview(catalog,demo,input);
      if(value.mode==="synthetic" && input.id==="access_find") called=true;
      return JSON.stringify(value);
    }
  });
  const agent=new Agent({name:"MapAble demo",model:process.env.OPENAI_MODEL,
    instructions:skill+"\nOnly use mapable_preview. Explicitly label all data synthetic. Never claim live access.",
    tools:[lookup], modelSettings:{store:false}});
  const runner=new Runner({tracingDisabled:true});
  const result=await runner.run(agent,"Call mapable_preview for access_find. What needs checking?",{maxTurns:3});
  if(!called) throw Error("No access fixture retrieved. Discarding output.");
  console.log("Synthetic exercise only. Unverified model wording.", result.finalOutput);
  console.log("Authoritative demo evidence",evidence);
}
