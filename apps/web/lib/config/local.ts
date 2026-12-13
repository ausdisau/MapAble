const MAX_PUBLIC_OFFERINGS = 500;
const OFFERING_ID = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Pilot mode requires explicit approval of individual offering IDs. Persistent
 * mode uses stored permission and approval records; it never falls back to this
 * list. An active or verified provider is not permission to publish its text.
 * Empty, malformed or oversized approval lists fail closed. The bound also
 * permits complete filtering before pagination without an unbounded table scan.
 */
export function getLocalConfig() {
  const configuredMode =
    process.env.MAPABLE_LOCAL_CATALOGUE_MODE ?? "pilot_allowlist";
  const catalogueMode =
    configuredMode === "pilot_allowlist" || configuredMode === "persistent"
      ? configuredMode
      : null;
  const enabled =
    catalogueMode !== null && process.env.MAPABLE_LOCAL_ENABLED === "true";
  const configuredIds = (process.env.MAPABLE_LOCAL_PUBLIC_OFFERING_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const publicOfferingIds =
    configuredIds.length <= MAX_PUBLIC_OFFERINGS &&
    configuredIds.every((id) => OFFERING_ID.test(id))
      ? [...new Set(configuredIds)]
      : [];

  return {
    enabled,
    catalogueMode,
    managementEnabled:
      catalogueMode !== null &&
      process.env.MAPABLE_LOCAL_MANAGEMENT_ENABLED === "true",
    requestsEnabled:
      enabled && process.env.MAPABLE_LOCAL_REQUESTS_ENABLED === "true",
    publicOfferingIds,
  };
}
