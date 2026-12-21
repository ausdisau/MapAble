import { z } from "zod";
import { district } from "./districts";
import { blankHome } from "./benchmarks";

const check=z.enum(["Met","Unmet","Unknown"]);
const example=z.strictObject({
  key:z.string().regex(/^demo-[0-9]{1,5}$/),
  council:z.string().refine(id=>Boolean(district(id))),
  weeklyRent:z.number().int().min(0).max(99999).optional(),
  entry:check.optional(),bath:check.optional(),doors:check.optional(),
  circulation:check.optional(),toilet:check.optional(),
}).refine(x=>x.weeklyRent!==undefined || [x.entry,x.bath,x.doors,x.circulation,x.toilet]
  .some(v=>v==="Met"||v==="Unmet"));
export const batch=z.strictObject({
  format:z.literal("mapable-demo-v1"),homes:z.array(example).min(1).max(12),
}).refine(b=>new Set(b.homes.map(h=>h.key)).size===b.homes.length);
export type Example=z.infer<typeof example>;
export function fromExample(item:Example,id:number,context:string) {
  const home=blankHome(id,item.council,context);
  home.sourceKey=item.key;
  home.rent=item.weeklyRent?.toString()??"";
  home.facts.entry=item.entry??"Unknown";
  home.facts.bath=item.bath??"Unknown";
  home.physical={doors:item.doors??"Unknown",circulation:item.circulation??"Unknown",toilet:item.toilet??"Unknown"};
  return home;
}
