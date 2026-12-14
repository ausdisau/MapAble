import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/lib/api/auth-handler", () => ({ requireApiSession: mocks.session }));
import { catalogueHttp, catalogueQuery } from "@/lib/local/catalogue-http";

const actor = { id: "provider-a", primaryRole: "provider_admin" };
function request(body = "{}", headers: Record<string, string> = {}) {
  return new Request(
    "https://mapable.example/api/provider/local-catalogue/draft",
    {
      method: "POST",
      body,
      headers: {
        origin: "https://mapable.example",
        "content-type": "application/json",
        ...headers,
      },
    },
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXTAUTH_URL", "https://mapable.example");
  vi.stubEnv("MAPABLE_LOCAL_MANAGEMENT_ENABLED", "true");
  mocks.session.mockResolvedValue(actor);
});
afterEach(() => vi.unstubAllEnvs());

describe("Local catalogue management browser boundary", () => {
  it.each([false, true])(
    "does not invoke catalogue work when the cookie session is denied (mutation=%s)",
    async (mutation) => {
      mocks.session.mockResolvedValue(new Response(null, { status: 401 }));
      const work = vi.fn();
      const incoming = mutation
        ? request()
        : new Request("https://mapable.example/api/provider/local-catalogue");
      const response = await catalogueHttp(incoming, work, mutation);
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: "SESSION_REQUIRED" });
      expect(mocks.session).toHaveBeenCalledTimes(1);
      expect(work).not.toHaveBeenCalled();
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    },
  );

  it("binds commands to the cookie actor and forbids caching", async () => {
    const save = vi.fn().mockResolvedValue({ created: true });
    const response = await catalogueHttp(
      request('{"title":"draft"}'),
      save,
      true,
    );
    expect(response.status).toBe(200);
    expect(save).toHaveBeenCalledWith(actor, { title: "draft" });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it.each([
    { authorization: "Bearer mobile-token" },
    {
      origin: "https://untrusted.example",
      host: "mapable.example",
      "x-forwarded-host": "mapable.example",
    },
    { "sec-fetch-site": "cross-site" },
    { "content-type": "text/plain" },
    { "content-type": "application/json-malicious" },
  ] as Array<Record<string, string>>)(
    "does not accept bearer, untrusted origins or non-JSON commands",
    async (headers) => {
      const save = vi.fn();
      const response = await catalogueHttp(request("{}", headers), save, true);
      expect([401, 403, 415]).toContain(response.status);
      expect(save).not.toHaveBeenCalled();
    },
  );

  it("fails closed when configured auth origin has a path", async () => {
    vi.stubEnv("NEXTAUTH_URL", "https://mapable.example/login");
    const save = vi.fn();
    expect((await catalogueHttp(request(), save, true)).status).toBe(503);
    expect(save).not.toHaveBeenCalled();
  });

  it("enforces the byte bound without trusting a missing Content-Length", async () => {
    const save = vi.fn();
    const response = await catalogueHttp(
      request(JSON.stringify({ text: "£".repeat(140000) })),
      save,
      true,
    );
    expect(response.status).toBe(413);
    expect(save).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON and unknown/duplicate query fields", async () => {
    expect((await catalogueHttp(request("{"), vi.fn(), true)).status).toBe(400);
    expect(() =>
      catalogueQuery(
        new Request(
          "https://mapable.example/?organisationId=a&organisationId=b",
        ),
        ["organisationId"],
      ),
    ).toThrow();
    expect(() =>
      catalogueQuery(new Request("https://mapable.example/?participantId=a"), [
        "organisationId",
      ]),
    ).toThrow();
  });

  it("does not expose private data or claim success when the domain command fails", async () => {
    const response = await catalogueHttp(
      request(),
      async () => {
        throw new Error("database private description");
      },
      true,
    );
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private description");
  });

  it("does not authenticate or invoke commands while management is disabled", async () => {
    vi.stubEnv("MAPABLE_LOCAL_MANAGEMENT_ENABLED", "false");
    const save = vi.fn();
    expect((await catalogueHttp(request(), save, true)).status).toBe(503);
    expect(mocks.session).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});
