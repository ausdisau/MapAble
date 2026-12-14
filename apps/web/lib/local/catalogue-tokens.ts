import { createHmac, timingSafeEqual } from "node:crypto";

import {
  LOCAL_CATALOGUE_POLICY_VERSION,
  LOCAL_NORMALISATION_VERSION,
  localCursorPayloadV2Schema,
  localReviewTokenPayloadV2Schema,
  type LocalCursorPayloadV2,
  type LocalReviewTokenPayloadV2,
  type LocalSearchV2,
} from "@/lib/local/catalogue-contracts";
import { normaliseLocalValue } from "@/lib/local/contracts";

const TOKEN_TTL_MS = 15 * 60 * 1000;
const MAX_TOKEN_LENGTH = 4096;
const KEY_ID = /^[a-zA-Z0-9_-]{1,32}$/;
const BASE64URL = /^[a-zA-Z0-9_-]+$/;

export class LocalCatalogueTokenConfigurationError extends Error {
  constructor() {
    super("LOCAL_CATALOGUE_TOKEN_CONFIGURATION");
    this.name = "LocalCatalogueTokenConfigurationError";
  }
}

export class LocalCatalogueTokenError extends Error {
  constructor(
    public readonly code: "INVALID_LOCAL_CURSOR" | "REVIEW_REFRESH_REQUIRED",
  ) {
    super(code);
    this.name = "LocalCatalogueTokenError";
  }
}

type SigningKeys = { activeKeyId: string; keys: ReadonlyMap<string, Buffer> };

/** Dedicated key ring; session secrets and browser supplied keys are never used. */
function signingKeys(): SigningKeys {
  try {
    const raw = process.env.MAPABLE_LOCAL_TOKEN_KEYS;
    const activeKeyId = process.env.MAPABLE_LOCAL_TOKEN_ACTIVE_KEY_ID;
    if (!raw || raw.length > 4096 || !activeKeyId || !KEY_ID.test(activeKeyId))
      throw new Error();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error();
    const entries = Object.entries(parsed);
    if (entries.length < 1 || entries.length > 5) throw new Error();
    const keys = new Map<string, Buffer>();
    for (const [id, value] of entries) {
      if (!KEY_ID.test(id) || typeof value !== "string") throw new Error();
      const secret = Buffer.from(value, "base64");
      if (
        secret.length < 32 ||
        secret.length > 64 ||
        secret.toString("base64") !== value
      )
        throw new Error();
      keys.set(id, secret);
    }
    if (!keys.has(activeKeyId)) throw new Error();
    return { activeKeyId, keys };
  } catch {
    throw new LocalCatalogueTokenConfigurationError();
  }
}

export function getLocalCatalogueActiveKeyId(): string {
  return signingKeys().activeKeyId;
}

/** Object key order cannot alter a fingerprint; requirement arrays are sorted separately. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`)
    .join(",")}}`;
}

function digest(purpose: string, value: unknown, keyId?: string): string {
  const ring = signingKeys();
  const key = ring.keys.get(keyId ?? ring.activeKeyId);
  if (!key) throw new LocalCatalogueTokenError("REVIEW_REFRESH_REQUIRED");
  const derived = createHmac("sha256", key)
    .update(`mapable_local:v2:${purpose}`)
    .digest();
  return createHmac("sha256", derived).update(canonical(value)).digest("hex");
}

export type LocalSemanticCriteria = Pick<
  LocalSearchV2,
  | "suburb"
  | "state"
  | "serviceType"
  | "deliveryMode"
  | "accessFeatures"
  | "communicationCapabilities"
>;

function canonicalCriteria(query: LocalSemanticCriteria) {
  return {
    suburb: normaliseLocalValue(query.suburb),
    state: query.state?.toUpperCase() ?? null,
    serviceType: query.serviceType
      ? normaliseLocalValue(query.serviceType)
      : null,
    deliveryMode: query.deliveryMode ?? null,
    accessFeatures: [
      ...new Set(query.accessFeatures.map(normaliseLocalValue)),
    ].sort(),
    communicationCapabilities: [
      ...new Set(query.communicationCapabilities.map(normaliseLocalValue)),
    ].sort(),
    policyVersion: LOCAL_CATALOGUE_POLICY_VERSION,
    normalisationVersion: LOCAL_NORMALISATION_VERSION,
  };
}

export function buildLocalQueryHash(
  query: LocalSearchV2,
  keyId?: string,
): string {
  return digest(
    "query-fingerprint",
    { ...canonicalCriteria(query), limit: query.limit },
    keyId,
  );
}

export function buildLocalCriteriaHash(
  query: LocalSemanticCriteria,
  coverageId: string,
  keyId?: string,
): string {
  return digest(
    "criteria-fingerprint",
    { ...canonicalCriteria(query), coverageId },
    keyId,
  );
}

export function buildLocalCoverageEvidenceDigest(
  value: unknown,
  keyId?: string,
): string {
  return digest("coverage-evidence-fingerprint", value, keyId);
}

function signature(
  purpose: "cursor" | "review",
  encoded: string,
  key: Buffer,
): Buffer {
  const derived = createHmac("sha256", key)
    .update(`mapable_local:v2:${purpose}`)
    .digest();
  return createHmac("sha256", derived).update(encoded).digest();
}

function encode(
  purpose: "cursor" | "review",
  payload: LocalCursorPayloadV2 | LocalReviewTokenPayloadV2,
): string {
  const key = signingKeys().keys.get(payload.keyId);
  if (!key) throw new LocalCatalogueTokenConfigurationError();
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  return `${encoded}.${signature(purpose, encoded, key).toString("base64url")}`;
}

function decode(
  purpose: "cursor" | "review",
  token: string,
  now: Date,
): LocalCursorPayloadV2 | LocalReviewTokenPayloadV2 {
  const ring = signingKeys();
  const code =
    purpose === "cursor" ? "INVALID_LOCAL_CURSOR" : "REVIEW_REFRESH_REQUIRED";
  try {
    if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH)
      throw new Error();
    const parts = token.split(".");
    if (parts.length !== 2 || parts.some((part) => !BASE64URL.test(part)))
      throw new Error();
    const [encoded, provided] = parts as [string, string];
    const bytes = Buffer.from(encoded, "base64url");
    if (bytes.toString("base64url") !== encoded) throw new Error();
    const object: unknown = JSON.parse(bytes.toString("utf8"));
    const payload =
      purpose === "cursor"
        ? localCursorPayloadV2Schema.parse(object)
        : localReviewTokenPayloadV2Schema.parse(object);
    const key = ring.keys.get(payload.keyId);
    if (!key) throw new Error();
    const actual = Buffer.from(provided, "base64url");
    const expected = signature(purpose, encoded, key);
    if (
      actual.toString("base64url") !== provided ||
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected)
    )
      throw new Error();
    const issuedAt = Date.parse(payload.issuedAt);
    const expiresAt = Date.parse(payload.expiresAt);
    if (
      issuedAt > now.getTime() ||
      expiresAt <= now.getTime() ||
      expiresAt <= issuedAt ||
      expiresAt - issuedAt > TOKEN_TTL_MS ||
      payload.policyVersion !== LOCAL_CATALOGUE_POLICY_VERSION
    )
      throw new Error();
    return payload;
  } catch {
    throw new LocalCatalogueTokenError(code);
  }
}

export function createLocalCursor(
  query: LocalSearchV2,
  lastOfferingId: string,
  now = new Date(),
): string {
  const keyId = getLocalCatalogueActiveKeyId();
  return encode(
    "cursor",
    localCursorPayloadV2Schema.parse({
      kind: "local_catalogue_cursor",
      version: 2,
      keyId,
      queryHash: buildLocalQueryHash(query, keyId),
      policyVersion: LOCAL_CATALOGUE_POLICY_VERSION,
      lastOfferingId,
      issuedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + TOKEN_TTL_MS).toISOString(),
    }),
  );
}

export function verifyLocalCursor(
  token: string,
  query: LocalSearchV2,
  now = new Date(),
): LocalCursorPayloadV2 {
  const payload = decode("cursor", token, now) as LocalCursorPayloadV2;
  if (payload.queryHash !== buildLocalQueryHash(query, payload.keyId)) {
    throw new LocalCatalogueTokenError("INVALID_LOCAL_CURSOR");
  }
  return payload;
}

export type LocalReviewFacts = Omit<
  LocalReviewTokenPayloadV2,
  "kind" | "version" | "keyId" | "issuedAt" | "expiresAt"
>;

export function createLocalReviewToken(
  facts: LocalReviewFacts,
  now = new Date(),
): string {
  const keyId = getLocalCatalogueActiveKeyId();
  return encode(
    "review",
    localReviewTokenPayloadV2Schema.parse({
      ...facts,
      kind: "local_catalogue_review",
      version: 2,
      keyId,
      issuedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + TOKEN_TTL_MS).toISOString(),
    }),
  );
}

/** A review token detects changed facts. It never establishes the participant actor. */
export function verifyLocalReviewToken(
  token: string,
  now = new Date(),
): LocalReviewTokenPayloadV2 {
  return decode("review", token, now) as LocalReviewTokenPayloadV2;
}
