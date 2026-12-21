import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/care/liveability-search/route";
import { unchanged } from "@/lib/social/search-intent";

const mocks = vi.hoisted(()=>({
  previewUser:vi.fn(),assistantEnabled:vi.fn(),checkIpRateLimit:vi.fn(),interpretTurn:vi.fn(),
}));
vi.mock("@/lib/social/preview-access",()=>mocks);
vi.mock("@/lib/api/ip-rate-limit",()=>mocks);
vi.mock("@/lib/social/search-agent",()=>mocks);

function request(consent=true,origin="https://example.test") {
  const body=JSON.stringify({message:"Compare all areas",consent});
  return new Request("https://example.test/api/care/liveability-search",{
    method:"POST",body,headers:{origin,"Content-Type":"application/json","Content-Length":String(body.length)},
  });
}

describe("invitation-only agent route",()=>{
  beforeEach(()=>{
    vi.resetAllMocks();
    mocks.assistantEnabled.mockReturnValue(true);
    mocks.previewUser.mockResolvedValue("demo");
    mocks.checkIpRateLimit.mockReturnValue(true);
    mocks.interpretTurn.mockResolvedValue(unchanged);
  });
  it("fails closed before the model call",async()=>{
    expect((await POST(request(false))).status).toBe(400);
    expect((await POST(request(true,"https://other.test"))).status).toBe(403);
    mocks.checkIpRateLimit.mockReturnValue(false);
    expect((await POST(request())).status).toBe(429);
    mocks.previewUser.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(404);
    mocks.assistantEnabled.mockReturnValue(false);
    expect((await POST(request())).status).toBe(404);
    expect(mocks.interpretTurn).not.toHaveBeenCalled();
  });
  it("sends only the current message and a signal to the interpreter",async()=>{
    const res=await POST(request());
    expect(await res.json()).toEqual(unchanged);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(mocks.interpretTurn).toHaveBeenCalledWith("Compare all areas",expect.any(AbortSignal));
  });
  it("never returns a provider exception to the browser",async()=>{
    mocks.interpretTurn.mockRejectedValue(new Error("private diagnostic"));
    const res=await POST(request());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({});
  });
});
