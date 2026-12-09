import { z } from "zod";

export const LOCAL_STATES = [
  "ACT",
  "NSW",
  "NT",
  "QLD",
  "SA",
  "TAS",
  "VIC",
  "WA",
] as const;

/** Compare whole catalogue values, never partial suburb or capability matches. */
export function normaliseLocalValue(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ");
}

const boundedText = (maximum: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maximum)
    .refine((value) =>
      Array.from(value).every(
        (character) =>
          character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127,
      ),
    );

export const localOfferingIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/);
export const localSuburbSchema = boundedText(100)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N}\s_'’().-]*$/u)
  .transform(normaliseLocalValue);
export const localStateSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.enum(LOCAL_STATES));
export const localServiceTypeSchema =
  boundedText(100).transform(normaliseLocalValue);
const requiredFeaturesSchema = z
  .array(boundedText(80).transform(normaliseLocalValue))
  .max(10)
  .default([])
  .transform((items) => [...new Set(items)]);

/** Private draft criteria remain distinct from provider-declared capabilities. */
export const localSearchCriteriaSchema = z
  .object({
    serviceType: localServiceTypeSchema.optional(),
    accessFeatures: requiredFeaturesSchema,
    communicationCapabilities: requiredFeaturesSchema,
  })
  .strict();
export type LocalSearchCriteria = z.output<typeof localSearchCriteriaSchema>;

export const localSearchQuerySchema = z
  .object({
    suburb: localSuburbSchema,
    state: localStateSchema.optional(),
    ...localSearchCriteriaSchema.shape,
    cursor: localOfferingIdSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export type LocalSearchQueryInput = z.input<typeof localSearchQuerySchema>;
export type LocalSearchQuery = z.output<typeof localSearchQuerySchema>;

export const localOfferingRequestQuerySchema = z
  .object({
    offeringId: localOfferingIdSchema,
    suburb: localSuburbSchema,
    state: localStateSchema.optional(),
    searchCriteria: localSearchCriteriaSchema.default({
      accessFeatures: [],
      communicationCapabilities: [],
    }),
  })
  .strict();
export type LocalOfferingRequestQuery = z.input<
  typeof localOfferingRequestQuerySchema
>;

const publicStrings = z.array(boundedText(200)).max(200);

/**
 * An explicitly approved provider declaration, not an eligibility assessment,
 * confirmed availability, registration claim, quotation or booking.
 * Strict schemas prevent accidental addition of private catalogue fields.
 */
export const localOfferingSchema = z
  .object({
    offeringId: localOfferingIdSchema,
    organisationId: localOfferingIdSchema,
    organisationName: boundedText(200),
    title: boundedText(120),
    description: z.string().trim().min(1).max(2000),
    serviceType: boundedText(100),
    serviceAreas: publicStrings,
    deliveryModes: publicStrings,
    accessFeatures: publicStrings,
    communicationCapabilities: publicStrings,
    evidence: z
      .object({
        status: z.enum(["declared", "unknown", "expired"]),
        expiresAt: z.string().datetime().nullable(),
      })
      .strict(),
    provenance: z
      .object({
        source: z.literal("provider_service_catalogue"),
        sourceId: localOfferingIdSchema,
        publication: z.literal("approved_for_local"),
      })
      .strict(),
    freshness: z.object({ updatedAt: z.string().datetime() }).strict(),
    availability: z.literal("unknown"),
    action: z.literal("review_private_care_draft"),
  })
  .strict()
  .refine((offering) => offering.provenance.sourceId === offering.offeringId, {
    message: "Source identity must match the offering.",
  });

export type LocalOffering = z.infer<typeof localOfferingSchema>;

export const localSearchResponseSchema = z
  .object({
    results: z.array(localOfferingSchema).max(50),
    nextCursor: localOfferingIdSchema.nullable(),
    hasMore: z.boolean(),
    requestsEnabled: z.boolean(),
  })
  .strict()
  .refine(
    (response) =>
      response.hasMore
        ? response.results.length > 0 &&
          response.nextCursor ===
            response.results[response.results.length - 1]?.offeringId
        : response.nextCursor === null,
    { message: "Pagination must describe the returned results." },
  );

export type LocalSearchResponse = z.infer<typeof localSearchResponseSchema>;

const SINGLE_PARAMETERS = [
  "suburb",
  "state",
  "serviceType",
  "cursor",
  "limit",
] as const;
const ARRAY_PARAMETERS = [
  "accessFeatures",
  "communicationCapabilities",
] as const;

/** Reject unknown and duplicate scalar parameters; allow repeated feature keys. */
export function parseLocalSearchParams(
  params: URLSearchParams,
): LocalSearchQuery {
  const allowed = new Set<string>([...SINGLE_PARAMETERS, ...ARRAY_PARAMETERS]);
  if (
    [...params.keys()].some((key) => !allowed.has(key)) ||
    SINGLE_PARAMETERS.some((key) => params.getAll(key).length > 1)
  ) {
    throw new Error("INVALID_LOCAL_SEARCH");
  }

  const input: Record<string, unknown> = {};
  for (const key of SINGLE_PARAMETERS) {
    const value = params.get(key);
    if (value !== null) input[key] = value;
  }
  for (const key of ARRAY_PARAMETERS) {
    input[key] = params.getAll(key).flatMap((value) => value.split(","));
  }
  return localSearchQuerySchema.parse(input);
}
