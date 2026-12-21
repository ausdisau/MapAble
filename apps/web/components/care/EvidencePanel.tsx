import { evidenceSnapshot } from "@/lib/social/evidence-snapshot";
import { sources } from "@/lib/social/public-evidence";

export async function EvidencePanel() {
  const {abs,care,transport,demo,checked}=await evidenceSnapshot();
  const event=transport?.event;
  const time=(value:string|number)=>new Date(value).toLocaleString("en-AU",{timeZone:"Australia/Sydney"});
  return <section className="mb-8 space-y-4 rounded-2xl border border-slate-300 bg-white p-5">
    <h2 className="text-2xl font-bold">Public data · Ryde LGA and configured transit stop</h2>
    <p>Checked {time(checked)} Sydney time. These figures are independent of the fictional map and scores. Reload to refresh.</p>
    <div className="grid gap-4 sm:grid-cols-2">
      <article><h3 className="font-bold">Care · NDIS</h3>
        <p>{!care?"Pinned release unavailable":care.count==null?"Release listed, local count unverified":care.count.toLocaleString("en-AU")+" participants"} · 30 September 2026. Worker capacity unknown.</p>
        <a className="underline" href={sources.directory}>NDIS participant releases</a></article>
      <article><h3 className="font-bold">Transport · TfNSW</h3>
        <p>{event?"Stop "+transport?.stopId+" · "+(event.estimated?"Estimated":"Scheduled")+" departure "+time(event.at):"No confirmed departure data"}. Check cancellations, step-free access and return services separately.</p>
        <a className="underline" href={sources.board}>Trip Planner data</a></article>
      <article><h3 className="font-bold">Employment · ABS Census 2021</h3>
        <p>{abs?.partTime==null?"Count unavailable":abs.partTime.toLocaleString("en-AU")+" residents worked part-time"}. Current vacancies unknown.</p>
        <a className="underline" href={sources.census}>Ryde Census employment</a></article>
      <article><h3 className="font-bold">Housing · ABS Census 2021</h3>
        <p>{abs?.rent==null?"Rent unavailable":"Median weekly rent A$"+abs.rent}. Current rents and dwelling access unknown.</p>
        <a className="underline" href={sources.census}>Ryde Census housing</a></article>
    </div>
    <p className="border-t pt-3">Neon simulation only · {demo?
      demo.samples+" samples, "+demo.stepfree+" marked step-free, "+demo.coverage+" with a numeric coverage estimate":"sandbox unavailable"}</p>
  </section>;
}
