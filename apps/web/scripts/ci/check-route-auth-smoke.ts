#!/usr/bin/env tsx
/**
 * Smoke: sensitive API route trees should import a server auth helper.
 * Heuristic — not a substitute for permission tests.
 */
import fs from "node:fs";
import path from "node:path";

import ts from "typescript";

const ROOT = process.cwd();

const SENSITIVE_PREFIXES = [
  "app/api/admin",
  "app/api/billing",
  "app/api/care",
  "app/api/transport",
  "app/api/invoices",
  "app/api/payments",
  "app/api/payouts",
  "app/api/consents",
  "app/api/consent",
  "app/api/incidents",
  "app/api/participant-profile",
  "app/api/data-vault",
  "app/api/local",
  "app/api/provider/local-catalogue",
];

const AUTH_IMPORT =
  /requireApi|requireAuth|getServerSession|auth\(|requireAdmin|getToken|requirePermission|requireApiPermission|requireApiAdmin|requireAnyBillingPermission|requireBilling|requireOrganisation|requireParticipant|adminRoutes|getBillingHandler|getParticipantsHandler|getWorkersHandler|getBookingsHandler|getSafeguardingHandler|getComplianceHandler|getCommandCentreHandler|CronSecret|ADMIN_CRON|verifyCron|assertCron|withAdmin|withAuthorization|canTriggerAdminIngestion|verifyN8nWebhookSignature|verifyWebhook|cron-auth/;

/** Intentionally public or low-sensitivity lookup routes (documented). */
const ALLOWLIST = new Set([
  "app/api/care/platform-org/route.ts",
  // Explicitly approved public catalogue projection; no participant records.
  // Private Local commands remain subject to this authentication gate.
  "app/api/local/search/route.ts",
]);

const HTTP_METHODS = new Set([
  "GET",
  "HEAD",
  "OPTIONS",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Only the two private catalogue trees may use this vetted delegation.
 * catalogueHttp performs requireApiSession before work, rejects bearer auth,
 * and requires the configured browser origin and JSON for mutation=true.
 * Its runtime boundary is covered by tests/local/catalogue-http.test.ts.
 * Parse syntax so a comment, unused import, lookalike helper or extra unguarded
 * method cannot satisfy this check. This does not replace domain permissions.
 */
function usesCatalogueHttpForEveryHandler(text: string): boolean {
  const source = ts.createSourceFile(
    "route.ts",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const imports = new Set<string>();
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.moduleSpecifier.text !== "@/lib/local/catalogue-http" ||
      statement.importClause?.isTypeOnly
    )
      continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const imported of bindings.elements) {
      if (
        !imported.isTypeOnly &&
        (imported.propertyName ?? imported.name).text === "catalogueHttp"
      )
        imports.add(imported.name.text);
    }
  }
  if (!imports.size) return false;

  let handlers = 0;
  for (const statement of source.statements) {
    // Re-exported methods are outside the narrowly reviewed route pattern.
    if (ts.isExportDeclaration(statement)) return false;
    const modifiers = ts.canHaveModifiers(statement)
      ? ts.getModifiers(statement)
      : undefined;
    if (!modifiers?.some((item) => item.kind === ts.SyntaxKind.ExportKeyword))
      continue;
    if (ts.isVariableStatement(statement)) {
      if (
        statement.declarationList.declarations.some(
          (item) =>
            !ts.isIdentifier(item.name) || HTTP_METHODS.has(item.name.text),
        )
      )
        return false;
      continue;
    }
    if (
      !ts.isFunctionDeclaration(statement) ||
      !statement.name ||
      !HTTP_METHODS.has(statement.name.text)
    )
      continue;
    handlers++;
    if (
      modifiers.some((item) => item.kind === ts.SyntaxKind.DefaultKeyword) ||
      statement.body?.statements.length !== 1 ||
      statement.parameters.some(
        (item) => !ts.isIdentifier(item.name) || imports.has(item.name.text),
      )
    )
      return false;
    const returned = statement.body.statements[0];
    if (!ts.isReturnStatement(returned) || !returned.expression) return false;
    const call = ts.isAwaitExpression(returned.expression)
      ? returned.expression.expression
      : returned.expression;
    if (
      !ts.isCallExpression(call) ||
      call.questionDotToken ||
      !ts.isIdentifier(call.expression) ||
      !imports.has(call.expression.text) ||
      call.arguments.length < 2 ||
      call.arguments.length > 3
    )
      return false;
    const request = statement.parameters[0]?.name;
    const [requestArgument, work, mutation] = call.arguments;
    if (
      !request ||
      !ts.isIdentifier(request) ||
      !ts.isIdentifier(requestArgument) ||
      requestArgument.text !== request.text ||
      (!ts.isArrowFunction(work) && !ts.isFunctionExpression(work))
    )
      return false;
    if (!READ_METHODS.has(statement.name.text)) {
      // Omitting this argument would omit the browser-origin mutation guard.
      if (mutation?.kind !== ts.SyntaxKind.TrueKeyword) return false;
    } else if (
      mutation &&
      mutation.kind !== ts.SyntaxKind.TrueKeyword &&
      mutation.kind !== ts.SyntaxKind.FalseKeyword
    )
      return false;
  }
  return handlers > 0;
}

function walkRoutes(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkRoutes(full, out);
    else if (entry.name === "route.ts" || entry.name === "route.tsx") {
      out.push(full);
    }
  }
  return out;
}

function main(): void {
  const errors: string[] = [];
  let scanned = 0;

  for (const prefix of SENSITIVE_PREFIXES) {
    const routes = walkRoutes(path.join(ROOT, prefix));
    for (const route of routes) {
      scanned++;
      const rel = path.relative(ROOT, route).split(path.sep).join("/");
      if (ALLOWLIST.has(rel)) continue;
      const text = fs.readFileSync(route, "utf8");
      if (/^app\/api\/(admin|provider)\/local-catalogue\//.test(rel)) {
        if (!usesCatalogueHttpForEveryHandler(text)) {
          errors.push(`${rel} — no verified catalogue session/origin wrapper`);
        }
        continue;
      }
      // Allow explicit public markers
      if (/PUBLIC_ROUTE|@public|allowAnonymous/.test(text)) continue;
      if (!AUTH_IMPORT.test(text)) {
        errors.push(`${rel} — no recognisable server auth helper import`);
      }
    }
  }

  // Cap noise: fail if more than a threshold of unauthenticated sensitive routes
  // Newly added sensitive routes without auth always fail.
  if (errors.length > 0) {
    console.error("Route auth smoke FAILED:");
    // Print first 40
    for (const e of errors.slice(0, 40)) console.error(`  - ${e}`);
    if (errors.length > 40) {
      console.error(`  … and ${errors.length - 40} more`);
    }
    process.exit(1);
  }

  console.log(`OK: route auth smoke (${scanned} sensitive routes)`);
}

main();
