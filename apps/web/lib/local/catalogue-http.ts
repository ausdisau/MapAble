import { ZodError } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import type { CurrentUser } from "@/lib/auth/current-user";
import { isLocalHostname } from "@/lib/config/canonical-url";
import {
  assertCatalogueManagementEnabled,
  LocalCatalogueError,
} from "@/lib/local/catalogue-authority";

const MAX_COMMAND_BYTES = 262_144;
export function catalogueResponse(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function browserOrigin(): string | null {
  try {
    const configured = new URL(process.env.NEXTAUTH_URL?.trim() ?? "");
    if (
      (configured.protocol !== "https:" &&
        !(
          configured.protocol === "http:" &&
          isLocalHostname(configured.hostname)
        )) ||
      configured.username ||
      configured.password ||
      configured.pathname !== "/" ||
      configured.search ||
      configured.hash
    )
      return null;
    return configured.origin;
  } catch {
    return null;
  }
}

async function boundedJson(request: Request): Promise<unknown> {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_COMMAND_BYTES)) {
    throw new LocalCatalogueError(
      "BODY_TOO_LARGE",
      413,
      "Save a smaller catalogue draft.",
    );
  }
  const reader = request.body?.getReader();
  if (!reader)
    throw new LocalCatalogueError(
      "INVALID_BODY",
      400,
      "A JSON request is required.",
    );
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > MAX_COMMAND_BYTES) {
        await reader.cancel();
        throw new LocalCatalogueError(
          "BODY_TOO_LARGE",
          413,
          "Save a smaller catalogue draft.",
        );
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    throw new LocalCatalogueError(
      "INVALID_BODY",
      400,
      "A valid UTF-8 JSON request is required.",
    );
  }
  return JSON.parse(text);
}

export function catalogueQuery(
  request: Request,
  allowed: readonly string[],
): Record<string, string> {
  const params = new URL(request.url).searchParams;
  if (
    [...params.keys()].some(
      (key) => !allowed.includes(key) || params.getAll(key).length > 1,
    )
  ) {
    throw new LocalCatalogueError(
      "INVALID_QUERY",
      400,
      "Check the catalogue filter details.",
    );
  }
  return Object.fromEntries(params.entries());
}

export async function catalogueHttp(
  request: Request,
  work: (actor: CurrentUser, body: unknown) => Promise<unknown>,
  mutation = false,
): Promise<Response> {
  try {
    assertCatalogueManagementEnabled();
    if (request.headers.has("authorization")) {
      return catalogueResponse(
        {
          code: "SESSION_REQUIRED",
          error: "Sign in to MapAble to manage the catalogue.",
        },
        401,
      );
    }
    if (mutation) {
      const origin = browserOrigin();
      if (!origin)
        throw new LocalCatalogueError(
          "LOCAL_ORIGIN_UNAVAILABLE",
          503,
          "Catalogue management is currently unavailable.",
        );
      if (
        request.headers.get("origin") !== origin ||
        request.headers.get("sec-fetch-site") === "cross-site"
      ) {
        throw new LocalCatalogueError(
          "ORIGIN_DENIED",
          403,
          "Manage the catalogue from MapAble.",
        );
      }
      if (
        request.headers
          .get("content-type")
          ?.split(";")[0]
          .trim()
          .toLowerCase() !== "application/json"
      ) {
        throw new LocalCatalogueError(
          "JSON_REQUIRED",
          415,
          "A JSON request is required.",
        );
      }
    }
    const actor = await requireApiSession();
    if (actor instanceof Response)
      return catalogueResponse(
        {
          error: "Sign in to MapAble to manage the catalogue.",
          code: "SESSION_REQUIRED",
        },
        actor.status,
      );
    const body = mutation ? await boundedJson(request) : undefined;
    return catalogueResponse(await work(actor, body));
  } catch (error) {
    if (error instanceof LocalCatalogueError)
      return catalogueResponse(
        { code: error.code, error: error.message },
        error.status,
      );
    if (error instanceof SyntaxError || error instanceof ZodError) {
      return catalogueResponse(
        {
          code: "VALIDATION_FAILED",
          error: "Check the catalogue details and try again.",
        },
        400,
      );
    }
    // No request body, private provider draft, evidence or database diagnostics
    // enter logs or error payloads. A failed write is never reported as saved.
    return catalogueResponse(
      {
        code: "CATALOGUE_UNAVAILABLE",
        error: "The catalogue could not be updated. Keep your draft and retry.",
      },
      503,
    );
  }
}
