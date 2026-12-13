import { catalogueHttp } from "@/lib/local/catalogue-http";
import { decideLocalPublication } from "@/lib/local/catalogue-publication-service";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return catalogueHttp(
    request,
    (actor, body) => decideLocalPublication(actor, body),
    true,
  );
}
