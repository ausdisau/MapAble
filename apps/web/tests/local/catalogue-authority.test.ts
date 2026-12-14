import type { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  assertCatalogueAuthority,
  assertCatalogueManagementEnabled,
} from "@/lib/local/catalogue-authority";
import {
  __resetBreakGlassSessionsForTests,
  openBreakGlassSession,
} from "@/lib/security/break-glass";

const actor = {
  id: "operator-a",
  primaryRole: "mapable_admin" as const,
  roles: ["mapable_admin" as const],
  email: "operator@example.invalid",
  name: "Synthetic operator",
  phone: null,
  locale: "en-AU",
  timezone: "Australia/Sydney",
};
function database(
  primaryRole = "provider_admin",
  membershipRole: string | null = "provider_admin",
) {
  const query = vi
    .fn()
    .mockImplementation(async (parts: TemplateStringsArray) => {
      if (parts.join("").includes('FROM "User"'))
        return [{ id: actor.id, primaryRole }];
      return membershipRole
        ? [{ id: "membership-a", role: membershipRole }]
        : [];
    });
  return {
    tx: { $queryRaw: query } as unknown as Prisma.TransactionClient,
    query,
  };
}
beforeEach(() => __resetBreakGlassSessionsForTests());
afterEach(() => {
  vi.unstubAllEnvs();
  __resetBreakGlassSessionsForTests();
});

describe("Local scoped catalogue authority", () => {
  it("requires the separate disabled-by-default management flag", () => {
    vi.stubEnv("MAPABLE_LOCAL_ENABLED", "true");
    vi.stubEnv("MAPABLE_LOCAL_MANAGEMENT_ENABLED", "false");
    expect(() => assertCatalogueManagementEnabled()).toThrow(
      "currently unavailable",
    );
  });

  it("uses the role on the actual organisation membership even for a multirole actor", async () => {
    const { tx, query } = database("participant", "provider_admin");
    const result = await assertCatalogueAuthority(
      tx,
      actor,
      "org-b",
      "provider",
      "submit",
    );
    expect(result).toMatchObject({
      organisationId: "org-b",
      scopedRole: "provider_admin",
      membershipId: "membership-a",
    });
    expect(query.mock.calls[1].slice(1)).toEqual([actor.id, "org-b"]);
    expect(
      query.mock.calls.every((call) => call[0].join("").includes("FOR UPDATE")),
    ).toBe(true);
  });

  it.each([null, "participant", "support_worker", "transport_operator"])(
    "does not turn global provider status and a %s membership into publication permission",
    async (membershipRole) => {
      const { tx } = database("provider_admin", membershipRole);
      await expect(
        assertCatalogueAuthority(tx, actor, "org-b", "provider", "submit"),
      ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    },
  );

  it("uses current Core identity rather than a stale admin cookie role", async () => {
    const { tx } = database("participant");
    await expect(
      assertCatalogueAuthority(tx, actor, "org-b", "operator", "review"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it.each([
    { organisationId: undefined, purpose: "tenant_write" as const },
    { organisationId: "org-a", purpose: "tenant_write" as const },
    { organisationId: "org-b", purpose: "tenant_read" as const },
  ])(
    "denies unscoped, other-organisation and read-only admin scopes",
    async (scope) => {
      vi.stubEnv("MAPABLE_REQUIRE_ADMIN_BREAK_GLASS", "true");
      openBreakGlassSession({
        admin: actor,
        ...scope,
        reason: "Synthetic publication review",
      });
      const { tx } = database("mapable_admin");
      await expect(
        assertCatalogueAuthority(tx, actor, "org-b", "operator", "review"),
      ).rejects.toMatchObject({ code: "OPERATOR_SCOPE_REQUIRED" });
    },
  );

  it("records the exact current operator scope separately from provider permission", async () => {
    vi.stubEnv("MAPABLE_REQUIRE_ADMIN_BREAK_GLASS", "true");
    const scope = openBreakGlassSession({
      admin: actor,
      organisationId: "org-b",
      purpose: "tenant_write",
      reason: "Synthetic publication review",
    });
    const { tx } = database("mapable_admin");
    expect(
      await assertCatalogueAuthority(tx, actor, "org-b", "operator", "review"),
    ).toMatchObject({
      basis: "core_operator_permission",
      permission: "catalogue:review",
      breakGlassId: scope.id,
    });
  });
});
