import { catalogueHttp } from "@/lib/local/catalogue-http";
import { withdrawLocalPublication } from "@/lib/local/catalogue-publication-service";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return catalogueHttp(
    request,
    (actor, body) => withdrawLocalPublication(actor, body),
    true,
  );
}
