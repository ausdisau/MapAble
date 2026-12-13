import { catalogueHttp, catalogueQuery } from "@/lib/local/catalogue-http";
import { getLocalCatalogueDetail } from "@/lib/local/catalogue-publication-service";

export const dynamic = "force-dynamic";
export async function GET(
  request: Request,
  context: { params: Promise<{ offeringId: string }> },
) {
  return catalogueHttp(request, async (actor) => {
    const { offeringId } = await context.params;
    const query = catalogueQuery(request, ["organisationId"]);
    return getLocalCatalogueDetail(
      actor,
      offeringId,
      query.organisationId,
      "provider",
    );
  });
}
