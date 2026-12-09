import { getLocalConfig } from "@/lib/config/local";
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
  if (!getLocalConfig().enabled) {
    return json(
      { error: "Local discovery is unavailable.", code: "LOCAL_DISABLED" },
      503,
    );
  }

  let query: LocalSearchQuery;
  try {
    if (request.url.length > 8192) throw new Error("INVALID_LOCAL_SEARCH");
    query = parseLocalSearchParams(new URL(request.url).searchParams);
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
    return json(await searchLocalOfferings(query));
  } catch {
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
