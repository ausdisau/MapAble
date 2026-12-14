import { catalogueHttp } from "@/lib/local/catalogue-http";
import { submitLocalPublication } from "@/lib/local/catalogue-publication-service";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return catalogueHttp(
    request,
    (actor, body) => submitLocalPublication(actor, body),
    true,
  );
}
