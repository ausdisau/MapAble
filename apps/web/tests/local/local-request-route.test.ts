import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: vi.fn(), create: vi.fn() }));
vi.mock("@/lib/api/auth-handler", () => ({ requireApiSession: mocks.session }));
vi.mock("@/lib/care/local-request-service", () => ({
  createLocalCareRequest: mocks.create,
  LocalCareRequestError: class extends Error {
    constructor(
      public code: string,
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
}));

import { POST } from "@/app/api/local/requests/route";
import { LocalCareRequestError } from "@/lib/care/local-request-service";

const actor = {
  id: "signed-in-participant",
  primaryRole: "participant",
  roles: ["participant"],
};
const body = {
  offeringId: "offering-one",
  description: "Private support details",
};
function request(
  options: {
    url?: string;
    origin?: string | null;
    contentType?: string;
    authorization?: string;
    text?: string;
    headers?: Record<string, string>;
  } = {},
) {
  return new Request(
    options.url ?? "https://mapable.example/api/local/requests",
    {
      method: "POST",
      headers: {
        "Content-Type": options.contentType ?? "application/json",
        ...(options.origin === null
          ? {}
          : { Origin: options.origin ?? "https://mapable.example" }),
        ...(options.authorization
          ? { Authorization: options.authorization }
          : {}),
        ...options.headers,
      },
      body: options.text ?? JSON.stringify(body),
    },
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
  vi.stubEnv("MAPABLE_LOCAL_REQUESTS_ENABLED", "true");
  vi.stubEnv("NEXTAUTH_URL", "https://mapable.example");
  mocks.session.mockResolvedValue(actor);
  mocks.create.mockResolvedValue({
    request: { id: "local-draft", status: "draft" },
    created: true,
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("Local browser draft route", () => {
  it("passes only the authenticated actor and sets private no-store", async () => {
    const response = await POST(
      request({
        headers: {
          "x-participant-id": "someone-else",
          "x-delegate-user-id": "another-person",
        },
      }),
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.create).toHaveBeenCalledWith(actor, body);
    expect(await response.json()).toMatchObject({
      request: { id: "local-draft", status: "draft" },
    });
  });

  it("returns 200 for an idempotent replay", async () => {
    mocks.create.mockResolvedValueOnce({
      request: { id: "local-draft", status: "draft" },
      created: false,
    });
    expect((await POST(request())).status).toBe(200);
  });

  it("accepts the configured browser origin when Next exposes an internal listener URL", async () => {
    vi.stubEnv("NEXTAUTH_URL", "http://127.0.0.1:3000/");
    const result = await POST(
      request({
        url: "http://0.0.0.0:3000/api/local/requests",
        origin: "http://127.0.0.1:3000",
        headers: {
          host: "127.0.0.1:3000",
          "sec-fetch-site": "same-origin",
        },
      }),
    );
    expect(result.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith(actor, body);
  });

  it("does not trust matching request and forwarded hosts as a substitute for the configured origin", async () => {
    const result = await POST(
      request({
        url: "https://other.example/api/local/requests",
        origin: "https://other.example",
        headers: {
          host: "other.example",
          "x-forwarded-host": "mapable.example",
          "x-forwarded-proto": "https",
          "sec-fetch-site": "same-origin",
        },
      }),
    );
    expect(result.status).toBe(403);
    expect(await result.json()).toMatchObject({ code: "ORIGIN_DENIED" });
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each([
    "http://mapable.example",
    "https://sub.mapable.example",
    "https://mapable.example:444",
    "https://mapable.example.attacker.test",
    "null",
  ])("rejects a different or opaque origin %s", async (origin) => {
    expect((await POST(request({ origin }))).status).toBe(403);
    expect(mocks.session).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    "",
    "not-a-url",
    "http://mapable.example",
    "https://user:password@mapable.example",
    "https://mapable.example/auth",
    "https://mapable.example/?origin=other",
    "https://mapable.example/#fragment",
    "file:///tmp/mapable",
  ])(
    "fails closed for an unusable configured auth origin %s",
    async (origin) => {
      vi.stubEnv("NEXTAUTH_URL", origin);
      const result = await POST(request());
      expect(result.status).toBe(503);
      expect(await result.json()).toMatchObject({
        code: "LOCAL_ORIGIN_UNAVAILABLE",
      });
      expect(mocks.session).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
    },
  );

  it("checks flags before session or database work", async () => {
    vi.stubEnv("MAPABLE_LOCAL_ENABLED", "false");
    expect((await POST(request())).status).toBe(503);
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each([null, "https://other.example"])(
    "rejects missing or cross-site origin %s",
    async (origin) => {
      const response = await POST(request({ origin }));
      expect(response.status).toBe(403);
      expect(mocks.create).not.toHaveBeenCalled();
    },
  );

  it("rejects a contradictory cross-site fetch header", async () => {
    expect(
      (await POST(request({ headers: { "sec-fetch-site": "cross-site" } })))
        .status,
    ).toBe(403);
  });

  it("does not silently treat a developer or mobile bearer as a cookie identity", async () => {
    expect(
      (await POST(request({ authorization: "Bearer test-unscoped-key" })))
        .status,
    ).toBe(401);
    expect(mocks.session).not.toHaveBeenCalled();
  });

  it("requires a signed-in session", async () => {
    mocks.session.mockResolvedValueOnce(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    const response = await POST(request());
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rejects non-JSON and malformed JSON", async () => {
    expect((await POST(request({ contentType: "text/plain" }))).status).toBe(
      415,
    );
    expect((await POST(request({ text: "{" }))).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("bounds request body size before the domain command", async () => {
    expect(
      (
        await POST(
          request({
            text: JSON.stringify({ description: "x".repeat(33_000) }),
          }),
        )
      ).status,
    ).toBe(413);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("returns a recoverable stale-service conflict", async () => {
    mocks.create.mockRejectedValueOnce(
      new LocalCareRequestError(
        "OFFERING_CHANGED",
        409,
        "Review the updated service.",
      ),
    );
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Review the updated service.",
      code: "OFFERING_CHANGED",
    });
  });

  it("does not expose backend error details or claim a successful save", async () => {
    mocks.create.mockRejectedValueOnce(new Error("Private database details"));
    const response = await POST(request());
    expect(response.status).toBe(503);
    const result = await response.text();
    expect(result).not.toContain("Private database details");
    expect(result).not.toContain(body.description);
  });
});
