import { ZodError } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import {
  createLocalCareRequest,
  LocalCareRequestError,
} from "@/lib/care/local-request-service";
import { isLocalHostname } from "@/lib/config/canonical-url";
import { getLocalConfig } from "@/lib/config/local";

export const dynamic = "force-dynamic";

function response(body: unknown, status: number) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function configuredBrowserOrigin(): string | null {
  // Next can construct request.url from its internal listener (for example
  // 0.0.0.0 behind a proxy). The configured auth origin is the browser boundary;
  // request-controlled Host/Forwarded headers must never establish that trust.
  try {
    const origin = new URL(process.env.NEXTAUTH_URL?.trim() ?? "");
    if (
      (origin.protocol !== "https:" &&
        !(origin.protocol === "http:" && isLocalHostname(origin.hostname))) ||
      origin.username ||
      origin.password ||
      origin.pathname !== "/" ||
      origin.search ||
      origin.hash
    ) {
      return null;
    }
    return origin.origin;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (!getLocalConfig().requestsEnabled) {
    return response(
      {
        error: "Saving Local drafts is unavailable.",
        code: "LOCAL_REQUESTS_DISABLED",
      },
      503,
    );
  }
  // Cookie-authenticated browser command. Native scopes are deliberately not
  // extended in this slice; an API key or mobile token cannot stand in for self.
  if (request.headers.has("authorization")) {
    return response({ error: "Sign in to MapAble to save your draft." }, 401);
  }
  const trustedOrigin = configuredBrowserOrigin();
  if (!trustedOrigin) {
    return response(
      {
        error: "Saving Local drafts is unavailable.",
        code: "LOCAL_ORIGIN_UNAVAILABLE",
      },
      503,
    );
  }
  if (
    request.headers.get("origin") !== trustedOrigin ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return response(
      { error: "Save your draft from MapAble.", code: "ORIGIN_DENIED" },
      403,
    );
  }
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  ) {
    return response({ error: "A JSON request is required." }, 415);
  }
  const actor = await requireApiSession();
  if (actor instanceof Response) {
    return response(
      { error: "Sign in to MapAble to save your draft." },
      actor.status,
    );
  }

  try {
    const body = await request.text();
    if (new TextEncoder().encode(body).length > 32_768) {
      return response({ error: "Your draft is too long." }, 413);
    }
    const result = await createLocalCareRequest(actor, JSON.parse(body));
    return response(result, result.created ? 201 : 200);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof ZodError) {
      return response(
        {
          error: "Check the service and draft details, then try again.",
          code: "VALIDATION_FAILED",
        },
        400,
      );
    }
    if (error instanceof LocalCareRequestError) {
      return response(
        {
          error: error.message,
          code: error.code,
          ...(error.existingRequestId
            ? { existingRequestId: error.existingRequestId }
            : {}),
        },
        error.status,
      );
    }
    // Do not log the body, locality or support narrative, or claim a save on failure.
    return response(
      {
        error: "Your draft could not be saved. Please retry.",
        code: "SAVE_FAILED",
      },
      503,
    );
  }
}
