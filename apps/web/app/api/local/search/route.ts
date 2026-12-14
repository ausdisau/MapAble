import { getLocalConfig } from "@/lib/config/local";
import {
  parseLocalSearchV2Params,
  type LocalSearchV2,
} from "@/lib/local/catalogue-contracts";
import { searchPersistentLocalOfferings } from "@/lib/local/catalogue-query";
import { LocalCatalogueTokenError } from "@/lib/local/catalogue-tokens";
import {
  parseLocalSearchParams,
  type LocalSearchQuery,
} from "@/lib/local/contracts";
import { searchLocalOfferings } from "@/lib/local/discovery-service";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: NO_CACHE_HEADERS });
}

export async function GET(request: Request) {
  const config = getLocalConfig();
  if (!config.enabled) {
    return json(
      { error: "Local discovery is unavailable.", code: "LOCAL_DISABLED" },
      503,
    );
  }

  let query:
    | { version: 1; input: LocalSearchQuery }
    | { version: 2; input: LocalSearchV2 };
  try {
    if (request.url.length > 8192) throw new Error("INVALID_LOCAL_SEARCH");
    query =
      config.catalogueMode === "persistent"
        ? {
            version: 2,
            input: parseLocalSearchV2Params(new URL(request.url).searchParams),
          }
        : {
            version: 1,
            input: parseLocalSearchParams(new URL(request.url).searchParams),
          };
  } catch {
    return json(
      {
        error: "Check the Local search filters.",
        code: "INVALID_LOCAL_SEARCH",
      },
      400,
    );
  }

  try {
    return json(
      query.version === 2
        ? await searchPersistentLocalOfferings(query.input)
        : await searchLocalOfferings(query.input),
    );
  } catch (error) {
    if (
      error instanceof LocalCatalogueTokenError &&
      error.code === "INVALID_LOCAL_CURSOR"
    ) {
      return json(
        {
          error:
            "Refresh these search results. Your requirements can stay the same.",
          code: "INVALID_LOCAL_CURSOR",
        },
        400,
      );
    }
    // Do not log search localities, personal support needs or database errors.
    return json(
      {
        error: "Local search is temporarily unavailable.",
        code: "LOCAL_SEARCH_UNAVAILABLE",
      },
      503,
    );
  }
}
