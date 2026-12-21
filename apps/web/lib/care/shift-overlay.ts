import { areas, bounds, inspect, type Filter } from "@/lib/care/shift-preview";
import { distanceKm } from "@/lib/map/geo";
import type { PublicTransitAdapter, GtfsRouteAccessibility } from "@/lib/transport/public-transit/types";

export const sites = [
  { lat:-33.817, lng:151.154, entry:"Step-free", bath:"Roll-in", route:"bus-400", stop:[-33.819,151.156], first:330, last:1370 },
  { lat:-33.84, lng:151.185, entry:"Unknown", bath:"Roll-in", route:"train-t1", stop:[-33.843,151.191], first:360, last:1410 },
  { lat:-33.867, lng:151.15, entry:"Step-free", bath:"Unknown", route:"bus-333", stop:[-33.862,151.157], first:420, last:1200 }
];

type Transit = { access: GtfsRouteAccessibility["wheelchairAccessible"]; alert:boolean; delay:number | null; cancelled:boolean };

export async function sampleTransit(feed: PublicTransitAdapter): Promise<Transit[]> {
  const alerts = await feed.getDisruptions();
  const updates = await feed.getRealtimeUpdates(sites.map(s => s.route));
  return Promise.all(sites.map(async s => {
    const route = await feed.getRouteAccessibility(s.route);
    const trip = updates.find(t => t.routeId === s.route);
    return {
      access:route?.wheelchairAccessible ?? "unknown",
      alert:alerts.some(a => a.affectedRouteIds.includes(s.route)),
      delay:trip?.delayMinutes ?? null,
      cancelled:trip?.cancelled ?? false,
    };
  }));
}

export type SampleTransit = Awaited<ReturnType<typeof sampleTransit>>;

export function compareSites(f: Filter, day:number, time:number, transit:SampleTransit, radius:number) {
  return sites.map((s,i) => {
    const area = areas[i];
    const slot = inspect({...f,area},day,time);
    const t = transit[i];
    const metres = distanceKm(s.lat,s.lng,s.stop[0],s.stop[1])*1000;
    const [start,end] = bounds[time];
    // Same daily span in the fixture. An overnight return needs next-day service.
    const returnTime = end >= 1440 ? end - 1440 : end;
    const span = start >= s.first && start <= s.last && returnTime >= s.first && returnTime <= s.last;
    const housing = s.entry === "Step-free" && s.bath === "Roll-in";
    const travel = !t ? "Unknown" : t.cancelled ? "Cancelled" : t.alert ? "Route alert" :
      !span ? "Outside service hours" : metres > radius ? "Beyond radius" :
      t.access !== "full" || t.delay === null || t.delay > 0 ? "Check journey" : "Within sample criteria";
    return { ...s, area, slot, housing, travel, metres:Math.round(metres), transit:t, span };
  });
}
export type SiteRows = ReturnType<typeof compareSites>;
