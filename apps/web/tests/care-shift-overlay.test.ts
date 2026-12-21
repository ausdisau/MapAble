import { describe, it, expect } from "vitest";

import { compareSites, sampleTransit } from "@/lib/care/shift-overlay";
import { initial, inspect } from "@/lib/care/shift-preview";
import { MockGtfsAdapter } from "@/lib/transport/public-transit/gtfs-adapter";

describe("shift overlay", () => {
  it("uses the grid's conflict and missing evidence decisions", async () => {
    const feed = await sampleTransit(new MockGtfsAdapter());
    const rows = compareSites(initial,1,1,feed,500);
    expect(rows[0].slot.state).toBe("Gap");
    for (const r of rows) expect(r.slot).toEqual(inspect({...initial,area:r.area},1,1));
    expect(rows[1].travel).toBe("Route alert");
    expect(rows[1].housing).toBe(false);
  });

  it("checks both ends of overnight service independently of radius", async () => {
    const feed = await sampleTransit(new MockGtfsAdapter());
    const rows = compareSites(initial,6,4,feed,1000);
    expect(rows[0].span).toBe(true);
    expect(rows[2].span).toBe(false);
    expect(rows[2].travel).toBe("Outside service hours");
    expect(rows[0].slot.state).toBe("Unknown");
  });

  it("distinguishes distance, missing evidence and cancellation", async () => {
    const feed = await sampleTransit(new MockGtfsAdapter());
    expect(compareSites(initial,0,1,feed,250)[0].travel).toBe("Beyond radius");
    expect(compareSites(initial,0,1,feed,500)[0].travel).toBe("Within sample criteria");
    expect(compareSites(initial,0,1,[],500)[0].travel).toBe("Unknown");
    feed[0].cancelled=true;
    expect(compareSites(initial,0,1,feed,500)[0].travel).toBe("Cancelled");
  });
});
