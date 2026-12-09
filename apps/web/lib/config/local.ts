const MAX_PUBLIC_OFFERINGS = 500;
const OFFERING_ID = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * The existing catalogue has no public-publication field. An active offering or
 * verified organisation is not permission to publish its catalogue text.
 * This pilot therefore requires explicit approval of individual offering IDs.
 * Empty, malformed or oversized approval lists fail closed. The bound also
 * permits complete filtering before pagination without an unbounded table scan.
 */
export function getLocalConfig() {
  const enabled = process.env.MAPABLE_LOCAL_ENABLED === "true";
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
    requestsEnabled:
      enabled && process.env.MAPABLE_LOCAL_REQUESTS_ENABLED === "true",
    publicOfferingIds,
  };
}
