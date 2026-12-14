import { catalogueHttp, catalogueQuery } from "@/lib/local/catalogue-http";
import { listLocalCatalogueOrganisations } from "@/lib/local/catalogue-publication-service";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return catalogueHttp(request, (actor) =>
    listLocalCatalogueOrganisations(
      actor,
      "operator",
      catalogueQuery(request, ["cursor", "limit"]),
    ),
  );
}
