import { catalogueHttp } from "@/lib/local/catalogue-http";
import { suspendLocalPublication } from "@/lib/local/catalogue-publication-service";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return catalogueHttp(
    request,
    (actor, body) => suspendLocalPublication(actor, body),
    true,
  );
}
