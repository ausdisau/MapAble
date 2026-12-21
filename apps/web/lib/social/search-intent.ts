import { z } from "zod";
import { areas, days, needs, services, windows } from "@/lib/care/shift-preview";
import { criteria } from "./liveability";

export const limits = {
  rent:[250,300,350,400,450,500,550,600,650,700,800,900,1000],
  minutes:[15,30,45,60,90,120], radius:[250,500,800,1000],
};

export const intentSchema = z.strictObject({
  action:z.enum(["compare","clarify"]),
  area:z.enum(areas).nullable(),
  service:z.enum(services).nullable(),
  day:z.enum(days).nullable(),
  week:z.enum(["Weekdays","Weekend"]).nullable(),
  period:z.enum(windows).nullable(),
  addNeeds:z.array(z.enum(needs)),
  addEssentials:z.array(z.enum(criteria)),
  rent:z.enum(limits.rent.map(String)).nullable(),
  radius:z.enum(limits.radius.map(String)).nullable(),
  minutes:z.enum(limits.minutes.map(String)).nullable(),
});
export type Intent = z.infer<typeof intentSchema>;
export const unchanged:Intent = {
  action:"compare", area:null, service:null, day:null, week:null, period:null,
  addNeeds:[], addEssentials:[], rent:null, radius:null, minutes:null,
};
