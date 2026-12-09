import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  assess: vi.fn(),
  review: vi.fn(),
  respond: vi.fn(),
  list: vi.fn(),
}));
vi.mock("@/lib/api/auth-handler", () => ({ requireApiSession: mocks.session }));
vi.mock("@/lib/fraudguard/service", () => ({
  assessBillingInvoice: mocks.assess,
  reviewFraudGuardCase: mocks.review,
  respondToFraudGuardCase: mocks.respond,
  listFraudGuardCases: mocks.list,
}));

import { POST as respond } from "@/app/api/fraudguard/cases/[caseId]/respond/route";
import { POST as review } from "@/app/api/fraudguard/cases/[caseId]/review/route";
import { GET as list } from "@/app/api/fraudguard/cases/route";
import { POST as assess } from "@/app/api/fraudguard/invoices/[invoiceId]/assess/route";

const actor = { id: "session-user", primaryRole: "participant" };
const caseContext = { params: Promise.resolve({ caseId: "case-1" }) };
const invoiceContext = { params: Promise.resolve({ invoiceId: "invoice-1" }) };
function post(body: unknown, origin = "https://mapable.example") {
  return new Request("https://mapable.example/api/fraudguard", {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify(body),
  });
}

describe("FraudGuard authenticated HTTP boundary", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("MAPABLE_FRAUDGUARD_MODE", "advisory");
    mocks.session.mockResolvedValue(actor);
    mocks.assess.mockResolvedValue({ id: "case-1" });
    mocks.review.mockResolvedValue({ id: "case-1" });
    mocks.respond.mockResolvedValue({ id: "case-1" });
    mocks.list.mockResolvedValue({ cases: [] });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("fails closed when the feature is not enabled", async () => {
    vi.stubEnv("MAPABLE_FRAUDGUARD_MODE", "live");
    expect((await assess(post({}), invoiceContext)).status).toBe(503);
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.assess).not.toHaveBeenCalled();
  });
  it("requires an authenticated session", async () => {
    mocks.session.mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    expect((await assess(post({}), invoiceContext)).status).toBe(401);
    expect(mocks.assess).not.toHaveBeenCalled();
  });
  it("rejects cross-origin cookie-authenticated writes", async () => {
    expect(
      (await assess(post({}, "https://attacker.example"), invoiceContext))
        .status,
    ).toBe(403);
    expect(mocks.assess).not.toHaveBeenCalled();
  });
  it("rejects missing origin rather than relying on a browser to protect writes", async () => {
    const request = post({});
    request.headers.delete("origin");
    expect((await assess(request, invoiceContext)).status).toBe(403);
  });
  it("derives the actor from the session, and accepts no tenant or actor override", async () => {
    expect(
      (
        await assess(
          post({ tenantId: "other", actorId: "admin" }),
          invoiceContext,
        )
      ).status,
    ).toBe(400);
    expect(mocks.assess).not.toHaveBeenCalled();
    const response = await assess(post({}), invoiceContext);
    expect(response.status).toBe(200);
    expect(mocks.assess).toHaveBeenCalledWith(actor, "invoice-1");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("requires an explicit conflict declaration and meaningful review reason", async () => {
    expect(
      (
        await review(
          post({
            decision: "valid",
            reason: "Verified the evidence",
            expectedVersion: 1,
          }),
          caseContext,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await review(
          post({
            decision: "valid",
            reason: "ok",
            expectedVersion: 1,
            conflictOfInterest: false,
          }),
          caseContext,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await review(
          post({
            decision: "valid",
            reason: "Verified the evidence",
            expectedVersion: 1,
            conflictOfInterest: true,
          }),
          caseContext,
        )
      ).status,
    ).toBe(400);
    expect(mocks.review).not.toHaveBeenCalled();
  });
  it("passes uncertainty and more-time responses without turning them into approval", async () => {
    const response = await respond(
      post({ response: "need_time", expectedVersion: 2 }),
      caseContext,
    );
    expect(response.status).toBe(200);
    expect(mocks.respond).toHaveBeenCalledWith(actor, "case-1", {
      response: "need_time",
      expectedVersion: 2,
    });
    expect(mocks.review).not.toHaveBeenCalled();
  });
  it("rejects autonomous financial commands and oversized bodies", async () => {
    expect(
      (
        await review(
          post({
            decision: "release_payment",
            reason: "This is a valid invoice",
            expectedVersion: 1,
            conflictOfInterest: false,
          }),
          caseContext,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await respond(
          post({
            response: "unsure",
            expectedVersion: 1,
            note: "x".repeat(9000),
          }),
          caseContext,
        )
      ).status,
    ).toBe(413);
    expect(mocks.review).not.toHaveBeenCalled();
    expect(mocks.respond).not.toHaveBeenCalled();
  });
  it("does not report success or leak database detail when persistence fails", async () => {
    mocks.assess.mockRejectedValue(new Error("database credential secret"));
    const response = await assess(post({}), invoiceContext);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("credential");
  });
  it("validates the cursor used by the client", async () => {
    expect(
      (
        await list(
          new Request(
            "https://mapable.example/api/fraudguard/cases?cursor=case-2",
          ),
        )
      ).status,
    ).toBe(200);
    expect(mocks.list).toHaveBeenCalledWith(actor, "case-2");
    expect(
      (
        await list(
          new Request(
            "https://mapable.example/api/fraudguard/cases?cursor=%3Cscript%3E",
          ),
        )
      ).status,
    ).toBe(400);
  });
});
