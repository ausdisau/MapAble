import type { Prisma } from "@prisma/client";

import type { CurrentUser } from "@/lib/auth/current-user";
import { hasPermission } from "@/lib/auth/permissions";

import { FraudGuardError } from "./config";

export interface FraudGuardScope {
  tenantId: string;
  organisationId: string;
}

/** Existing identity + explicit memberships. There is deliberately no global admin bypass. */
export async function fraudGuardScopes(
  db: Prisma.TransactionClient,
  user: CurrentUser,
): Promise<FraudGuardScope[]> {
  const memberships = await db.organisationMember.findMany({
    where: { userId: user.id },
    select: { organisationId: true, role: true },
  });
  const organisationIds = memberships
    .filter(
      (membership) =>
        hasPermission(membership.role, "invoice:read:org") ||
        hasPermission(membership.role, "billing:view_provider") ||
        hasPermission(membership.role, "billing:audit"),
    )
    .map((membership) => membership.organisationId);
  if (!organisationIds.length) return [];
  const workspaces = await db.enterpriseProviderWorkspace.findMany({
    where: {
      organisationId: { in: organisationIds },
      tenantId: { not: null },
      tenant: { status: "active", memberships: { some: { userId: user.id } } },
    },
    select: { tenantId: true, organisationId: true },
  });
  return workspaces.flatMap((workspace) =>
    workspace.tenantId
      ? [
          {
            tenantId: workspace.tenantId,
            organisationId: workspace.organisationId,
          },
        ]
      : [],
  );
}

export function readableCaseWhere(
  user: CurrentUser,
  scopes: FraudGuardScope[],
): Prisma.FraudGuardCaseWhereInput {
  return {
    OR: [
      { participantId: user.id },
      ...scopes.map((scope) => ({
        tenantId: scope.tenantId,
        organisationId: scope.organisationId,
      })),
    ],
  };
}

export function hasScope(
  scopes: FraudGuardScope[],
  scope: FraudGuardScope,
): boolean {
  return scopes.some(
    (candidate) =>
      candidate.tenantId === scope.tenantId &&
      candidate.organisationId === scope.organisationId,
  );
}

export async function assertActiveWorkspace(
  db: Prisma.TransactionClient,
  scope: FraudGuardScope,
): Promise<void> {
  if (!scope.tenantId || !scope.organisationId)
    throw new FraudGuardError(
      "SCOPE_REQUIRED",
      403,
      "An active workspace is required.",
    );
  const workspace = await db.enterpriseProviderWorkspace.findFirst({
    where: {
      tenantId: scope.tenantId,
      organisationId: scope.organisationId,
      tenant: { status: "active" },
    },
    select: { organisationId: true },
  });
  if (!workspace)
    throw new FraudGuardError("NOT_FOUND", 404, "Record not found.");
}

export async function reviewerAllowed(
  db: Prisma.TransactionClient,
  user: CurrentUser,
  scope: FraudGuardScope,
  scopes: FraudGuardScope[],
  excludedActorIds: string[],
): Promise<boolean> {
  if (!hasScope(scopes, scope) || excludedActorIds.includes(user.id))
    return false;
  const grant = await db.fraudGuardReviewerGrant.findFirst({
    where: {
      tenantId: scope.tenantId,
      organisationId: scope.organisationId,
      userId: user.id,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      NOT: { grantedByUserId: user.id },
    },
    select: { id: true },
  });
  return Boolean(grant);
}
