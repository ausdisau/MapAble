import type { Prisma } from "@prisma/client";

import type { CurrentUser } from "@/lib/auth/current-user";
import { hasPermission } from "@/lib/auth/permissions";
import { getLocalConfig } from "@/lib/config/local";
import {
  getActiveBreakGlass,
  isAdminBreakGlassRequired,
} from "@/lib/security/break-glass";

export class LocalCatalogueError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "LocalCatalogueError";
  }
}

export type CatalogueAuthorityKind = "provider" | "operator";
export type CatalogueAuthorityReceipt = {
  version: 1;
  actorUserId: string;
  organisationId: string;
  action: string;
  basis: "organisation_member_role" | "core_operator_permission";
  membershipId?: string;
  scopedRole?: string;
  permission?: string;
  breakGlassId?: string;
  checkedAt: string;
};

export function assertCatalogueManagementEnabled(): void {
  if (!getLocalConfig().managementEnabled) {
    throw new LocalCatalogueError(
      "CATALOGUE_MANAGEMENT_DISABLED",
      503,
      "Catalogue management is currently unavailable.",
    );
  }
}

/** An organisation-specific provider role is authoritative, not a global role. */
export function hasProviderCatalogueRole(
  role: string | null | undefined,
): boolean {
  return role === "provider_admin";
}

/**
 * Re-read and lock Core identity/membership inside the transaction. Callers lock
 * the Organisation first, then take offering/entry locks after this check.
 * No Tenant identity, participant authority or client-supplied actor is inferred.
 */
export async function assertCatalogueAuthority(
  tx: Prisma.TransactionClient,
  actor: Pick<CurrentUser, "id">,
  organisationId: string,
  kind: CatalogueAuthorityKind,
  action: string,
): Promise<CatalogueAuthorityReceipt> {
  const users = await tx.$queryRaw<Array<{ id: string; primaryRole: string }>>`
    SELECT id, "primaryRole"::text AS "primaryRole"
    FROM "User" WHERE id = ${actor.id} FOR UPDATE
  `;
  const current = users[0];
  if (!current) {
    throw new LocalCatalogueError("UNAUTHORIZED", 401, "Sign in to MapAble.");
  }
  const checkedAt = new Date().toISOString();
  if (kind === "provider") {
    const members = await tx.$queryRaw<Array<{ id: string; role: string }>>`
      SELECT id, role::text AS role FROM "OrganisationMember"
      WHERE "userId" = ${actor.id} AND "organisationId" = ${organisationId}
      FOR UPDATE
    `;
    const member = members[0];
    if (!member || !hasProviderCatalogueRole(member.role)) {
      throw new LocalCatalogueError(
        "FORBIDDEN",
        403,
        "A provider administrator for this organisation must manage its catalogue.",
      );
    }
    return {
      version: 1,
      actorUserId: actor.id,
      organisationId,
      action,
      basis: "organisation_member_role",
      membershipId: member.id,
      scopedRole: member.role,
      checkedAt,
    };
  }

  const permission =
    action === "suspend" ? "catalogue:suspend" : "catalogue:review";
  if (
    current.primaryRole !== "mapable_admin" ||
    !hasPermission("mapable_admin", permission)
  ) {
    throw new LocalCatalogueError(
      "FORBIDDEN",
      403,
      "Catalogue review requires an authorised MapAble operator.",
    );
  }
  const breakGlass = getActiveBreakGlass(actor.id, organisationId);
  // Core's generic helper also accepts unscoped sessions. Local deliberately
  // requires the exact organisation and a write/safety purpose when enforced.
  if (
    isAdminBreakGlassRequired() &&
    (!breakGlass ||
      breakGlass.organisationId !== organisationId ||
      !["tenant_write", "incident_response", "security_investigation"].includes(
        breakGlass.purpose,
      ))
  ) {
    throw new LocalCatalogueError(
      "OPERATOR_SCOPE_REQUIRED",
      403,
      "Open an authorised write or safety review for this organisation first.",
    );
  }
  return {
    version: 1,
    actorUserId: actor.id,
    organisationId,
    action,
    basis: "core_operator_permission",
    permission,
    ...(breakGlass?.organisationId === organisationId
      ? { breakGlassId: breakGlass.id }
      : {}),
    checkedAt,
  };
}
