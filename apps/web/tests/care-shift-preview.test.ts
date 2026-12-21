import { describe, expect, it } from "vitest";

import { areas, coverage, delivery, initial, inspect, interpret, services } from "@/lib/care/shift-preview";

describe("care shift preview", () => {
  it("partitions the week", () => {
    expect(coverage(initial)).toHaveLength(35);
    expect(coverage({...initial,week:"Weekend"})).toHaveLength(10);
    expect(coverage({...initial,week:"Weekdays"})).toHaveLength(25);
  });
  it("keeps incomplete evidence distinct from conflicts", () => {
    expect(inspect(initial,0,0).state).toBe("Reported");
    expect(inspect({...initial,required:["Backup"]},0,0).state).toBe("Check");
    expect(inspect(initial,0,4).state).toBe("Gap");
    expect(inspect(initial,6,4).state).toBe("Unknown");
    expect(inspect({...initial,area:areas[1],service:services[2]},1,1).state).toBe("Unknown");
  });
  it("retains essential preferences across chat updates", () => {
    const updated=interpret({...initial,required:["AAC"]},"Weekend morning in Demo East with backup");
    expect(updated?.required).toEqual(["AAC","Backup"]);
    expect(updated && coverage(updated)).toHaveLength(2);
    expect(interpret(initial,"unrecognised")).toBeNull();
  });
  it("keeps delivery arithmetic separate", () => {
    expect(delivery("0","0")?.percent).toBeNull();
    expect(delivery("40","28")).toEqual({percent:70,difference:12});
    expect(delivery("","1")).toBeNull();
    expect(delivery("-1","0")).toBeNull();
  });
});
