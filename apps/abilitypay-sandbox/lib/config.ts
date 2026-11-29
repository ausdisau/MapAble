import { createHash, createPrivateKey, timingSafeEqual } from "node:crypto";
import type { Role } from "./domain";
import { SandboxError } from "./domain";

export type SandboxEnvironment = Readonly<Record<string, string | undefined>>;

export function requireSandbox(env: SandboxEnvironment = process.env) {
  if (
    env.ABILITYPAY_SANDBOX_ENABLED !== "true" ||
    (env.VERCEL === "1" && env.VERCEL_ENV !== "preview") ||
    (env.VERCEL_ENV && env.VERCEL_ENV !== "preview")
  ) {
    throw new SandboxError(503, "sandbox_disabled");
  }
}

export function databaseUrl(env: SandboxEnvironment = process.env): string {
  let url: URL;
  try {
    url = new URL(env.ABILITYPAY_DATABASE_URL || "");
  } catch {
    throw new SandboxError(503, "sandbox_database_unavailable");
  }
  const local = env.ABILITYPAY_LOCAL_DATABASE === "true" && !env.VERCEL &&
    !env.VERCEL_ENV && url.hostname === "127.0.0.1";
  if (
    url.protocol !== "postgresql:" ||
    url.hostname !== env.ABILITYPAY_DATABASE_HOST ||
    (!local && !url.hostname.endsWith(".neon.tech")) ||
    url.pathname !== "/abilitypay_sandbox" ||
    url.username !== "abilitypay_runtime" ||
    !url.password
  ) {
    throw new SandboxError(503, "sandbox_database_unavailable");
  }
  url.searchParams.set("sslmode", local ? "disable" : "verify-full");
  return url.toString();
}

const digest = (value: string) => createHash("sha256").update(value).digest();

export function authenticate(
  request: Request,
  roles: Role[],
  env: SandboxEnvironment = process.env,
): Role {
  const credentials = [
    ["intake", env.ABILITYPAY_INTAKE_TOKEN],
    ["participant_review", env.ABILITYPAY_REVIEW_TOKEN],
    ["finance", env.ABILITYPAY_FINANCE_TOKEN],
  ] as const;
  const values = credentials.map((entry) => entry[1]);
  if (values.some((key) => !key || key.length < 32) || new Set(values).size !== 3) {
    throw new SandboxError(503, "sandbox_auth_unavailable");
  }
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ") || header.length > 512) {
    throw new SandboxError(401, "authentication_required");
  }
  const presented = digest(header.slice(7));
  const match = credentials.find(([, value]) => timingSafeEqual(digest(value!), presented));
  if (!match) throw new SandboxError(401, "authentication_required");
  if (!roles.includes(match[0])) throw new SandboxError(403, "action_not_permitted");
  return match[0];
}

export function auditKey(env: SandboxEnvironment = process.env) {
  try {
    const key = createPrivateKey({
      key: Buffer.from(env.ABILITYPAY_AUDIT_PRIVATE_KEY || "", "base64"),
      format: "der",
      type: "pkcs8",
    });
    if (key.asymmetricKeyType === "ed25519") return key;
  } catch {
    // Credentials remain outside error responses.
  }
  throw new SandboxError(503, "sandbox_audit_unavailable");
}

export function checkoutOrigin(env: SandboxEnvironment = process.env): string {
  try {
    const url = new URL(env.ABILITYPAY_ORIGIN || "https://" + env.VERCEL_URL);
    const local = env.VERCEL !== "1" && url.hostname === "127.0.0.1";
    if (
      !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash &&
      ((local && url.protocol === "http:") ||
        (url.protocol === "https:" && url.hostname.endsWith(".vercel.app")))
    ) return url.origin;
  } catch {
    // Return a configuration error without echoing the supplied URL.
  }
  throw new SandboxError(503, "sandbox_origin_unavailable");
}
