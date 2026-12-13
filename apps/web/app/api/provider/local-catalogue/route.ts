import { catalogueHttp, catalogueQuery } from "@/lib/local/catalogue-http";
import { listLocalCatalogue } from "@/lib/local/catalogue-publication-service";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return catalogueHttp(request, (actor) =>
    listLocalCatalogue(
      actor,
      catalogueQuery(request, ["organisationId", "cursor", "limit", "status"]),
      "provider",
    ),
  );
}
