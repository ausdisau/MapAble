import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

const appRoot = process.cwd();
const scanner = path.join(appRoot, "scripts/ci/check-route-auth-smoke.ts");
const tsxLoader = pathToFileURL(
  createRequire(path.join(appRoot, "package.json")).resolve("tsx"),
).href;
const temporaryRoots: string[] = [];
const wrapperImport =
  'import { catalogueHttp } from "@/lib/local/catalogue-http";';
const readHandler = `export async function GET(request: Request) {
  return catalogueHttp(request, async (actor) => ({ id: actor.id }));
}`;
const writeHandler = `export async function POST(request: Request) {
  return catalogueHttp(request, async (actor, body) => ({ actor: actor.id, body }), true);
}`;

function scanFixtures(routes: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), "mapable-route-auth-smoke-"));
  temporaryRoots.push(root);
  for (const [relative, source] of Object.entries(routes)) {
    const destination = path.join(root, relative);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, source);
  }
  return spawnSync(process.execPath, ["--import", tsxLoader, scanner], {
    cwd: root,
    encoding: "utf8",
    timeout: 15_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("route authentication smoke: private catalogue delegation", () => {
  it("recognises the exact cookie-session wrapper for reads and origin-guarded writes in both trees", () => {
    const result = scanFixtures({
      "app/api/admin/local-catalogue/route.ts": `${wrapperImport}\n${readHandler}`,
      "app/api/admin/local-catalogue/decision/route.ts": `${wrapperImport}\n${writeHandler}`,
      "app/api/provider/local-catalogue/route.ts": `${wrapperImport}\n${readHandler}`,
      "app/api/provider/local-catalogue/draft/route.ts": `${wrapperImport}\n${writeHandler}`,
      "app/api/provider/local-catalogue/alias/route.ts": `
        import { catalogueHttp as guardedCatalogue } from "@/lib/local/catalogue-http";
        export const dynamic = "force-dynamic";
        export async function GET(request: Request) {
          return await guardedCatalogue(request, async (actor) => ({ id: actor.id }));
        }
      `,
      "app/api/care/existing/route.ts": `
        import { requireApiSession } from "@/lib/api/auth-handler";
        export async function GET() {
          return requireApiSession();
        }
      `,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(
      "OK: route auth smoke (6 sensitive routes)",
    );
  });

  it("rejects unauthenticated provider routes and lookalikes, even with a public marker or unused real import", () => {
    const unguarded = `export async function GET() {
      return Response.json({ privateDraft: "must not become public" });
    }`;
    const cases: Record<string, string> = {
      unauthenticated: unguarded,
      "unused-import": `${wrapperImport}\n${unguarded}`,
      "public-comment": `// PUBLIC_ROUTE requireApiSession\n${unguarded}`,
      "comment-only": `/* ${wrapperImport}\n${readHandler} */\n${unguarded}`,
      "lookalike-module": `import { catalogueHttp } from "@/lib/local/catalogue-http-lookalike";\n${readHandler}`,
      "lookalike-export": `import { otherHelper as catalogueHttp } from "@/lib/local/catalogue-http";\n${readHandler}`,
      "type-only-import": `import type { catalogueHttp } from "@/lib/local/catalogue-http";\n${readHandler}`,
      "missing-origin-guard": `${wrapperImport}\n${writeHandler.replace(", true)", ")")}`,
      "disabled-origin-guard": `${wrapperImport}\n${writeHandler.replace(", true)", ", false)")}`,
      "unguarded-second-method": `${wrapperImport}\n${readHandler}\nexport async function POST() { return Response.json({ saved: true }); }`,
      "unguarded-handler-variable": `${wrapperImport}\n${readHandler}\nexport const POST = async () => Response.json({ saved: true });`,
      "work-before-authentication": `${wrapperImport}\nexport async function POST(request: Request) { await saveWithoutActor(); return catalogueHttp(request, async () => ({}), true); }`,
      "evaluated-work-argument": `${wrapperImport}\nexport async function POST(request: Request) { return catalogueHttp(request, saveWithoutActor(), true); }`,
      "shadowed-wrapper": `${wrapperImport}\nexport async function GET(request: Request, catalogueHttp: Function) { return catalogueHttp(request, async () => ({})); }`,
    };
    const routes = Object.fromEntries(
      Object.entries(cases).map(([name, source], index) => [
        `app/api/${index % 2 ? "admin" : "provider"}/local-catalogue/${name}/route.ts`,
        source,
      ]),
    );
    const result = scanFixtures(routes);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Route auth smoke FAILED");
    for (const relative of Object.keys(routes)) {
      expect(result.stderr).toContain(
        `${relative} — no verified catalogue session/origin wrapper`,
      );
    }
    expect(result.stdout).not.toContain("OK:");
  });
});
