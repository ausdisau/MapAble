import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const webRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const require = createRequire(import.meta.url);
const prismaPackagePath = require.resolve("prisma/package.json");
const configEntry = createRequire(prismaPackagePath).resolve("@prisma/config");
const configRequire = createRequire(configEntry);
const { loadConfigFromFile } = configRequire(configEntry);
const prismaCli = path.resolve(
  path.dirname(prismaPackagePath),
  readJson(prismaPackagePath).bin.prisma,
);

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mapable-prisma-config-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  function write(relative, content) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  }
  return { root, write };
}

test("Prisma 6 resolves the reviewed parent-specific Deepmerge 8 override", () => {
  assert.equal(readJson(prismaPackagePath).version, "6.19.2");
  const configPackage = path.resolve(
    path.dirname(configEntry),
    "../package.json",
  );
  assert.equal(readJson(configPackage).version, "6.19.2");
  const mergeEntry = configRequire.resolve("deepmerge-ts");
  const mergePackage = path.resolve(
    path.dirname(mergeEntry),
    "../package.json",
  );
  assert.equal(readJson(mergePackage).version, "8.0.0");
  const overrides = readJson(path.join(webRoot, "package.json")).pnpm.overrides;
  assert.equal(overrides["@prisma/config@6.19.2>deepmerge-ts"], "8.0.0");
  assert.equal(
    overrides["deepmerge-ts"],
    undefined,
    "no global major override",
  );
});

test("config loading preserves nested paths, arrays and functions and rejects invalid input", async (t) => {
  const f = fixture(t);
  const configFile = f.write(
    "prisma.config.mjs",
    `export default {
      schema: "./prisma/schema.prisma",
      migrations: { path: "./prisma/migrations", seed: "node seed.mjs" },
      experimental: { externalTables: true, studio: true },
      tables: { external: ["alpha", "beta"] },
      enums: { external: ["state_one"] },
      studio: { adapter: async () => ({ adapterName: "synthetic", provider: "sqlite" }) }
    };`,
  );
  const result = await loadConfigFromFile({ configRoot: f.root, configFile });
  assert.equal(result.error, undefined, JSON.stringify(result.error));
  assert.equal(result.config.schema, path.join(f.root, "prisma/schema.prisma"));
  assert.equal(
    result.config.migrations.path,
    path.join(f.root, "prisma/migrations"),
  );
  assert.equal(result.config.migrations.seed, "node seed.mjs");
  assert.deepEqual(result.config.tables.external, ["alpha", "beta"]);
  assert.deepEqual(result.config.enums.external, ["state_one"]);
  assert.equal(typeof result.config.studio.adapter, "function");

  const invalidFile = f.write(
    "invalid.config.mjs",
    "export default { schema: 42 };",
  );
  const invalid = await loadConfigFromFile({
    configRoot: f.root,
    configFile: invalidFile,
  });
  assert.ok(invalid.error, "invalid configuration must fail");
  const missingRoot = path.join(f.root, "no-config");
  fs.mkdirSync(missingRoot);
  const absent = await loadConfigFromFile({ configRoot: missingRoot });
  assert.equal(absent.error, undefined);
  assert.equal(absent.resolvedPath, null);
});

test("Prisma validates, generates and migrates an isolated SQLite fixture", (t) => {
  const f = fixture(t);
  // Reuse installed packages read-only. Generated output and the database are
  // explicitly inside this temporary fixture, never in the application tree.
  fs.symlinkSync(
    path.join(webRoot, "node_modules"),
    path.join(f.root, "node_modules"),
    "dir",
  );
  f.write(
    "package.json",
    JSON.stringify({ name: "prisma-config-smoke", private: true }),
  );
  f.write(
    "prisma/schema.prisma",
    `generator client {
      provider = "prisma-client-js"
      output = "../generated/client"
    }
    datasource db {
      provider = "sqlite"
      url = "file:./smoke.db"
    }
    model SmokeRecord {
      id Int @id
      name String
    }
    `,
  );
  f.write("prisma/migrations/migration_lock.toml", 'provider = "sqlite"\n');
  f.write(
    "prisma/migrations/20261209000000_smoke/migration.sql",
    'CREATE TABLE "SmokeRecord" ("id" INTEGER NOT NULL PRIMARY KEY, "name" TEXT NOT NULL);\n',
  );
  const configFile = f.write(
    "prisma.config.mjs",
    `export default {
      schema: "./prisma/schema.prisma",
      migrations: { path: "./prisma/migrations" },
      engine: "classic",
      datasource: { url: "file:./smoke.db" }
    };`,
  );

  function prisma(args) {
    return execFileSync(
      process.execPath,
      [prismaCli, ...args, "--config", configFile],
      {
        cwd: f.root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 60_000,
        env: {
          ...process.env,
          DATABASE_URL: "file:./smoke.db",
          DIRECT_URL: "file:./smoke.db",
          PRISMA_GENERATE_SKIP_AUTOINSTALL: "1",
          PRISMA_HIDE_UPDATE_MESSAGE: "1",
          CHECKPOINT_DISABLE: "1",
          RUST_LOG: "info",
        },
      },
    );
  }

  assert.match(prisma(["validate"]), /schema.*valid/);
  prisma(["generate"]);
  assert.ok(fs.existsSync(path.join(f.root, "generated/client/index.js")));
  prisma(["migrate", "deploy"]);
  assert.match(prisma(["migrate", "status"]), /Database schema is up to date/);
  assert.ok(fs.existsSync(path.join(f.root, "prisma/smoke.db")));
});
