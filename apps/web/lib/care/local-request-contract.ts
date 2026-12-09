import { z } from "zod";

import {
  localSearchCriteriaSchema,
  localStateSchema,
  localSuburbSchema,
} from "@/lib/local/contracts";
import { careRequestTypeSchema } from "@/lib/validation/care";

/** The participant, organisation and disclosure authority are never body fields. */
export const localCareRequestSchema = z
  .object({
    offeringId: z.string().trim().min(1).max(128),
    offeringUpdatedAt: z.string().datetime(),
    suburb: localSuburbSchema,
    state: localStateSchema.optional(),
    searchCriteria: localSearchCriteriaSchema,
    requestType: careRequestTypeSchema,
    title: z.string().trim().min(3).max(200),
    description: z.string().trim().min(1).max(5000),
    idempotencyKey: z
      .string()
      .uuid()
      .transform((value) => value.toLowerCase()),
    reviewed: z.literal(true),
  })
  .strict();

export type LocalCareRequestInput = z.infer<typeof localCareRequestSchema>;

export type LocalCareRequestResult = {
  request: { id: string; status: "draft" };
  created: boolean;
};
