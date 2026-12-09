import { z } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import type { CurrentUser } from "@/lib/auth/current-user";

import { assertFraudGuardEnabled, FraudGuardError } from "./config";
import { PARTICIPANT_RESPONSES, REVIEW_DECISIONS } from "./types";

export const reviewInputSchema = z
  .object({
    decision: z.enum(REVIEW_DECISIONS),
    reason: z.string().trim().min(12).max(1500),
    expectedVersion: z.number().int().positive(),
    conflictOfInterest: z.literal(false),
  })
  .strict();

export const participantInputSchema = z
  .object({
    response: z.enum(PARTICIPANT_RESPONSES),
    note: z.string().trim().max(1500).optional(),
    expectedVersion: z.number().int().positive(),
  })
  .strict();

export async function readFraudGuardJson(request: Request): Promise<unknown> {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  )
    throw new FraudGuardError("JSON_REQUIRED", 415, "Send a JSON request.");
  const reader = request.body?.getReader();
  if (!reader)
    throw new FraudGuardError(
      "INVALID_REQUEST",
      400,
      "A request body is required.",
    );
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 8192) {
        await reader.cancel();
        throw new FraudGuardError(
          "BODY_TOO_LARGE",
          413,
          "The response is too long.",
        );
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof FraudGuardError) throw error;
    throw new FraudGuardError(
      "INVALID_REQUEST",
      400,
      "The request could not be read.",
    );
  } finally {
    reader.releaseLock();
  }
}

/** All cookie-authenticated writes are same-origin. Webhooks use independent signature guards. */
export function assertFraudGuardOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin)
    throw new FraudGuardError(
      "ORIGIN_DENIED",
      403,
      "This action must be submitted from MapAble.",
    );
}

export function fraudGuardJson(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function withFraudGuardApi(
  request: Request,
  work: (user: CurrentUser) => Promise<unknown>,
): Promise<Response> {
  try {
    assertFraudGuardEnabled();
    const user = await requireApiSession();
    if (user instanceof Response) return user;
    if (request.method !== "GET") assertFraudGuardOrigin(request);
    return fraudGuardJson(await work(user));
  } catch (error) {
    if (error instanceof z.ZodError)
      return fraudGuardJson(
        {
          error: "Check the response fields and try again.",
          code: "INVALID_REQUEST",
        },
        400,
      );
    if (error instanceof FraudGuardError)
      return fraudGuardJson(
        { error: error.message, code: error.code },
        error.status,
      );
    return fraudGuardJson(
      {
        error:
          "Invoice review is temporarily unavailable. Nothing has been approved or rejected. Try again or contact support.",
        code: "REVIEW_UNAVAILABLE",
      },
      503,
    );
  }
}
