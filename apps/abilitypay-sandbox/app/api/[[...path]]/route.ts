import { sandboxRequest } from "../../../lib/http";

export const runtime = "nodejs";
export const maxDuration = 25;

type Context = { params: Promise<{ path?: string[] }> };

async function handle(request: Request, context: Context) {
  return sandboxRequest(request, (await context.params).path ?? []);
}

export const GET = handle;
export const POST = handle;
