import { afterEach, expect, test, vi } from "vitest";
import { discover, extract, manifest, scrape } from "./pipeline";
const source={ref:"fiction",url:"https://example.org/a",permission:"test-only",
  lga:"16700",until:"2099-01-01T00:00:00Z"};
afterEach(()=>{vi.unstubAllGlobals();});
test("features preserve barriers and unknowns",()=>{
  const x=extract("Step-free entrance. No roll-in shower. Wide doorways. Limited turning space.");
  expect(x.vector).toEqual([1,0,0,1,1,0,0,1,0,0]);
  expect(x.claims.toilet).toBe("unknown");
});
test("contradictions and plans are uncertain",()=>{
  expect(extract("Stairs only. Level entry. Planned hobless shower.").vector).toEqual(Array(10).fill(0));
});
test("withdrawals suppress listings",()=>expect(extract("Already rented").withdrawn).toBe(true));
test("manifest rejects duplicates, unrelated areas and credentials",()=>{
  for(const a of [[source,source],[{...source,lga:"00000"}],[{...source,url:"https://a:b@example.org/a"}]])
    expect(manifest.safeParse(a).success).toBe(false);
});
test("Exa cannot add arbitrary listings",async()=>{
  vi.stubGlobal("fetch",async()=>Response.json({results:[{url:"https://example.org/b"},{url:source.url}]}));
  expect(await discover("Example",manifest.parse([source]),"fake")).toEqual([source]);
});
test("Firecrawl rejects changed destinations",async()=>{
  vi.stubGlobal("fetch",async()=>Response.json({success:true,data:{markdown:"a".repeat(60),
    metadata:{statusCode:200,url:"https://example.org/b",sourceURL:source.url}}}));
  await expect(scrape(source,"fake")).rejects.toThrow();
});
test("expired permissions prevent requests",async()=>{
  const call=vi.fn();
  vi.stubGlobal("fetch",call);
  await expect(scrape({...source,until:"2000-01-01T00:00:00Z"},"fake")).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
});
