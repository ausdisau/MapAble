/**
 * Deterministic CI/pilot users for authenticated Playwright accessibility.
 * Password for all seeded users: Password123!
 * Safe for disposable test databases only — never run against production.
 */
import { PrismaClient, type MapAbleUserRole } from "@prisma/client";

import { seedMapAbleCore } from "./seed-mapable-core";

const prisma = new PrismaClient();

/** bcrypt hash for `Password123!` (same as seed-mapable-core). */
const PASSWORD_HASH =
  "$2b$10$3M5Pn.9r2FhZq.zxdgVhJuX56pWpG7PUViH0931hNLOkDcOM3g/TO";

const LOCAL_FIXTURE_OFFERING_ID = "a11y-local-community-offering";

/** This optional fixture is restricted to the dedicated loopback CI database. */
function assertDisposableLocalFixtureDatabase(): void {
  for (const variable of ["DATABASE_URL", "DIRECT_URL"] as const) {
    let target: URL;
    try {
      target = new URL(process.env[variable] ?? "");
    } catch {
      throw new Error(
        "The Local accessibility fixture requires the disposable mapable_a11y database.",
      );
    }
    if (
      !["postgresql:", "postgres:"].includes(target.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
      target.pathname !== "/mapable_a11y"
    ) {
      throw new Error(
        "The Local accessibility fixture is restricted to loopback mapable_a11y databases.",
      );
    }
  }
  if (
    process.env.MAPABLE_LOCAL_ENABLED !== "true" ||
    process.env.MAPABLE_LOCAL_REQUESTS_ENABLED !== "true" ||
    process.env.MAPABLE_LOCAL_PUBLIC_OFFERING_IDS !== LOCAL_FIXTURE_OFFERING_ID
  ) {
    throw new Error(
      "Enable only the synthetic Local offering for this accessibility fixture.",
    );
  }
}

/** Stage 2 tests accept only loopback CI or an explicitly named isolated Neon database. */
function assertDisposableLocalCatalogueDatabase(): void {
  const expected = process.env.MAPABLE_LOCAL_SYNTHETIC_DATABASE_URL;
  for (const variable of ["DATABASE_URL", "DIRECT_URL"] as const) {
    let target: URL;
    try {
      target = new URL(process.env[variable] ?? "");
    } catch {
      throw new Error(
        "Local catalogue accessibility tests require an explicitly configured disposable database.",
      );
    }
    const postgres = ["postgresql:", "postgres:"].includes(target.protocol);
    const loopback =
      ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) &&
      target.pathname === "/mapable_a11y";
    const isolatedNeon =
      process.env.MAPABLE_LOCAL_SYNTHETIC_TESTS === "true" &&
      Boolean(expected) &&
      process.env[variable] === expected &&
      target.hostname.endsWith(".neon.tech") &&
      target.pathname === "/mapable_local_catalogue_synthetic";
    if (!postgres || (!loopback && !isolatedNeon)) {
      throw new Error(
        "Refusing Local catalogue fixture outside loopback mapable_a11y or the exact explicit mapable_local_catalogue_synthetic Neon database.",
      );
    }
  }
  if (process.env.MAPABLE_LOCAL_MANAGEMENT_ENABLED !== "true") {
    throw new Error(
      "Enable catalogue management explicitly for its isolated accessibility fixture.",
    );
  }
}

async function seedLocalCatalogueManagementFixture(
  providerId: string,
): Promise<void> {
  const organisationId = "a11y-local-catalogue-org";
  await prisma.organisation.upsert({
    where: { id: organisationId },
    create: {
      id: organisationId,
      name: "Synthetic Local Catalogue Provider",
      organisationType: "care_provider",
      status: "active",
      verificationStatus: "verified",
      contactEmail: "catalogue-a11y@mapable.test",
      ndisRegistrationClaimed: false,
    },
    update: { status: "active", verificationStatus: "verified" },
  });
  await prisma.organisationMember.upsert({
    where: { userId_organisationId: { userId: providerId, organisationId } },
    create: { userId: providerId, organisationId, role: "provider_admin" },
    update: { role: "provider_admin" },
  });
  const offering = {
    organisationId,
    serviceType: "community_access",
    title: "Synthetic Local catalogue service",
    description:
      "Synthetic catalogue accessibility fixture. No real service is provided.",
    serviceAreas: [],
    deliveryModes: [],
    accessibilityFeatures: [],
    communicationCapabilities: [],
    status: "active",
    evidenceExpiresAt: null,
    deletedAt: null,
  };
  await prisma.providerServiceOffering.upsert({
    where: { id: "a11y-local-catalogue-offering" },
    create: { id: "a11y-local-catalogue-offering", ...offering },
    update: offering,
  });
  // No permission, approval, evidence dates or publication are inferred here.
}

async function seedLocalAccessibilityOffering(): Promise<void> {
  const organisation = await prisma.organisation.upsert({
    where: { id: "a11y-local-care-org" },
    create: {
      id: "a11y-local-care-org",
      name: "Synthetic Local Care Provider",
      organisationType: "care_provider",
      status: "active",
      verificationStatus: "verified",
      contactEmail: "local-a11y@mapable.test",
      ndisRegistrationClaimed: false,
      serviceRegions: ["Parramatta, NSW"],
    },
    update: { status: "active", verificationStatus: "verified" },
  });
  const offering = {
    id: LOCAL_FIXTURE_OFFERING_ID,
    organisationId: organisation.id,
    serviceType: "community_access",
    title: "Synthetic Local community support",
    description:
      "Synthetic accessibility test offering. No real service is provided.",
    serviceAreas: ["Parramatta, NSW"],
    deliveryModes: ["in_person"],
    accessibilityFeatures: ["step_free", "accessible_toilet"],
    communicationCapabilities: ["aac"],
    status: "active",
    evidenceExpiresAt: new Date("2099-12-31T00:00:00.000Z"),
    deletedAt: null,
  };
  await prisma.providerServiceOffering.upsert({
    where: { id: LOCAL_FIXTURE_OFFERING_ID },
    create: offering,
    update: offering,
  });
}

export const A11Y_PILOT_USERS = {
  participant: {
    email: "participant@mapable.test",
    password: "Password123!",
    role: "participant" as const,
  },
  provider: {
    email: "provider@mapable.test",
    password: "Password123!",
    role: "provider_admin" as const,
  },
  coordinator: {
    email: "coordinator@mapable.test",
    password: "Password123!",
    role: "support_coordinator" as const,
  },
  admin: {
    email: "admin@mapable.test",
    password: "Password123!",
    role: "mapable_admin" as const,
  },
} as const;

async function ensureUser(input: {
  name: string;
  email: string;
  primaryRole: MapAbleUserRole;
}): Promise<string> {
  const user = await prisma.user.upsert({
    where: { email: input.email },
    create: {
      name: input.name,
      email: input.email,
      passwordHash: PASSWORD_HASH,
      primaryRole: input.primaryRole,
      phone: "0400 000 000",
    },
    update: {
      passwordHash: PASSWORD_HASH,
      primaryRole: input.primaryRole,
    },
  });
  await prisma.userRoleAssignment.upsert({
    where: { userId_role: { userId: user.id, role: input.primaryRole } },
    create: { userId: user.id, role: input.primaryRole, isPrimary: true },
    update: { isPrimary: true },
  });
  return user.id;
}

export async function seedA11yPilot(): Promise<void> {
  const includeLocalFixture = process.env.MAPABLE_A11Y_LOCAL_FIXTURE === "true";
  const includeCatalogueFixture =
    process.env.MAPABLE_A11Y_LOCAL_CATALOGUE_FIXTURE === "true";
  // Fail before any seed writes if the optional Local fixture targets another database.
  if (includeLocalFixture) assertDisposableLocalFixtureDatabase();
  if (includeCatalogueFixture) assertDisposableLocalCatalogueDatabase();
  await seedMapAbleCore();

  const providerId = await ensureUser({
    name: "Demo Provider Admin",
    email: A11Y_PILOT_USERS.provider.email,
    primaryRole: "provider_admin",
  });

  const careOrg = await prisma.organisation.upsert({
    where: { id: "seed-care-org" },
    create: {
      id: "seed-care-org",
      name: "Demo Care Services Pty Ltd",
      organisationType: "care_provider",
      contactEmail: "care@demo.mapable.test",
      verificationStatus: "verified",
      ndisRegistrationClaimed: true,
      serviceRegions: ["Melbourne Metro"],
    },
    update: {},
  });

  await prisma.organisationMember.upsert({
    where: {
      userId_organisationId: {
        userId: providerId,
        organisationId: careOrg.id,
      },
    },
    create: {
      userId: providerId,
      organisationId: careOrg.id,
      role: "provider_admin",
    },
    update: { role: "provider_admin" },
  });

  // Ensure coordinator/admin password hashes are always the known test password.
  await ensureUser({
    name: "Sam Coordinator",
    email: A11Y_PILOT_USERS.coordinator.email,
    primaryRole: "support_coordinator",
  });
  await ensureUser({
    name: "MapAble Admin",
    email: A11Y_PILOT_USERS.admin.email,
    primaryRole: "mapable_admin",
  });

  if (includeLocalFixture) await seedLocalAccessibilityOffering();
  if (includeCatalogueFixture)
    await seedLocalCatalogueManagementFixture(providerId);

  console.log(
    "A11y pilot seed ready:",
    Object.values(A11Y_PILOT_USERS)
      .map((u) => u.email)
      .join(", "),
  );
}

async function main(): Promise<void> {
  try {
    await seedA11yPilot();
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
