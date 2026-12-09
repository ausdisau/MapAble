import type { Prisma } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CurrentUser } from "@/lib/auth/current-user";
import {
  assertActiveWorkspace,
  fraudGuardScopes,
  hasScope,
  readableCaseWhere,
  reviewerAllowed,
} from "@/lib/fraudguard/access";

const scope = { tenantId: "demo-tenant-a", organisationId: "demo-org-a" };
const user: CurrentUser = {
  id: "demo-reviewer-a",
  email: "reviewer@example.invalid",
  name: "Demo reviewer",
  phone: null,
  timezone: "Australia/Sydney",
  locale: "en-AU",
  primaryRole: "provider_admin",
  roles: ["provider_admin"],
};

function database() {
  const mocks = {
    organisationMember: { findMany: vi.fn().mockResolvedValue([]) },
    enterpriseProviderWorkspace: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    fraudGuardReviewerGrant: { findFirst: vi.fn().mockResolvedValue(null) },
  };
  return { mocks, db: mocks as unknown as Prisma.TransactionClient };
}

afterEach(() => vi.useRealTimers());

describe("FraudGuard workspace access", () => {
  it("does not grant a global admin access without explicit organisation membership", async () => {
    const { mocks, db } = database();
    expect(
      await fraudGuardScopes(db, {
        ...user,
        primaryRole: "mapable_admin",
        roles: ["mapable_admin"],
      }),
    ).toEqual([]);
    expect(mocks.enterpriseProviderWorkspace.findMany).not.toHaveBeenCalled();
  });

  it("requires an eligible organisation role and membership of its active tenant", async () => {
    const { mocks, db } = database();
    mocks.organisationMember.findMany.mockResolvedValue([
      { organisationId: "demo-org-a", role: "provider_admin" },
      { organisationId: "demo-org-b", role: "support_worker" },
    ]);
    mocks.enterpriseProviderWorkspace.findMany.mockResolvedValue([scope]);
    expect(await fraudGuardScopes(db, user)).toEqual([scope]);
    expect(mocks.organisationMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: user.id } }),
    );
    expect(mocks.enterpriseProviderWorkspace.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organisationId: { in: ["demo-org-a"] },
          tenantId: { not: null },
          tenant: {
            status: "active",
            memberships: { some: { userId: user.id } },
          },
        },
      }),
    );
  });

  it("does not promote a global admin's ordinary organisation membership into an eligible role", async () => {
    const { mocks, db } = database();
    mocks.organisationMember.findMany.mockResolvedValue([
      { organisationId: "demo-org-a", role: "support_worker" },
    ]);
    expect(
      await fraudGuardScopes(db, {
        ...user,
        primaryRole: "mapable_admin",
        roles: ["mapable_admin"],
      }),
    ).toEqual([]);
    expect(mocks.enterpriseProviderWorkspace.findMany).not.toHaveBeenCalled();
  });

  it("keeps tenant and organisation together rather than authorising either independently", () => {
    expect(hasScope([scope], scope)).toBe(true);
    expect(hasScope([scope], { ...scope, tenantId: "demo-tenant-b" })).toBe(
      false,
    );
    expect(hasScope([scope], { ...scope, organisationId: "demo-org-b" })).toBe(
      false,
    );
    expect(readableCaseWhere(user, [scope])).toEqual({
      OR: [{ participantId: user.id }, scope],
    });
    expect(readableCaseWhere(user, [])).toEqual({
      OR: [{ participantId: user.id }],
    });
  });

  it("rejects absent or inactive workspace mappings without broadening the query", async () => {
    const { mocks, db } = database();
    await expect(
      assertActiveWorkspace(db, { ...scope, tenantId: "" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(mocks.enterpriseProviderWorkspace.findFirst).not.toHaveBeenCalled();
    await expect(assertActiveWorkspace(db, scope)).rejects.toMatchObject({
      status: 404,
    });
    expect(mocks.enterpriseProviderWorkspace.findFirst).toHaveBeenCalledWith({
      where: { ...scope, tenant: { status: "active" } },
      select: { organisationId: true },
    });
  });
});

describe("FraudGuard independent reviewer permission", () => {
  it("rejects an out-of-scope user even if a grant lookup would return a row", async () => {
    const { mocks, db } = database();
    mocks.fraudGuardReviewerGrant.findFirst.mockResolvedValue({
      id: "demo-grant",
    });
    expect(
      await reviewerAllowed(
        db,
        user,
        scope,
        [{ ...scope, tenantId: "demo-tenant-b" }],
        [],
      ),
    ).toBe(false);
    expect(mocks.fraudGuardReviewerGrant.findFirst).not.toHaveBeenCalled();
  });

  it("rejects financial authors, case creators and participants through the excluded actor set", async () => {
    const { mocks, db } = database();
    mocks.fraudGuardReviewerGrant.findFirst.mockResolvedValue({
      id: "demo-grant",
    });
    expect(await reviewerAllowed(db, user, scope, [scope], [user.id])).toBe(
      false,
    );
    expect(mocks.fraudGuardReviewerGrant.findFirst).not.toHaveBeenCalled();
  });

  it("requires an unrevoked, unexpired grant made by another person in the exact scope", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T01:00:00Z"));
    const { mocks, db } = database();
    expect(await reviewerAllowed(db, user, scope, [scope], [])).toBe(false);
    expect(mocks.fraudGuardReviewerGrant.findFirst).toHaveBeenCalledWith({
      where: {
        ...scope,
        userId: user.id,
        revokedAt: null,
        expiresAt: { gt: new Date("2026-12-09T01:00:00Z") },
        NOT: { grantedByUserId: user.id },
      },
      select: { id: true },
    });
    mocks.fraudGuardReviewerGrant.findFirst.mockResolvedValue({
      id: "demo-grant",
    });
    expect(await reviewerAllowed(db, user, scope, [scope], [])).toBe(true);
  });
});
