import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const sourceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const gates = ["check-domain-ownership.ts", "check-migration-integrity.ts"];
const originalMigration =
  "prisma/migrations/20260101000000_initial/migration.sql";
const initialSql = "CREATE TABLE initial_record (id INTEGER PRIMARY KEY);\n";

function fixture(t, { monorepo = true, files = {} } = {}) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "mapable-ci-gates-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const app = monorepo ? path.join(repo, "apps/web") : repo;

  function write(relative, content, root = app) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }

  const gitEnvironment = { ...process.env };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) {
    delete gitEnvironment[key];
  }
  function git(args, input) {
    return execFileSync(
      "git",
      [
        "-c",
        "user.name=MapAble CI fixture",
        "-c",
        "user.email=ci-fixture@example.invalid",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: repo, env: gitEnvironment, encoding: "utf8", input },
    ).trim();
  }

  for (const gate of gates) {
    write(
      `scripts/ci/${gate}`,
      fs.readFileSync(path.join(sourceRoot, "scripts/ci", gate), "utf8"),
    );
  }
  write("docs/remediation/DOMAIN_OWNERSHIP.md", "# Domain owners\n");
  write(originalMigration, initialSql);
  write("scripts/ci/allowed-migration-repairs.json", '{"repairs":[]}\n');
  for (const [relative, content] of Object.entries(files)) {
    write(relative, content);
  }

  function commit() {
    git(["add", "."]);
    git(["commit", "--quiet", "--no-verify", "-m", "CI fixture"]);
    return git(["rev-parse", "HEAD"]);
  }

  git(["init", "--quiet"]);
  const base = commit();

  function run(gate, { env = {}, cwd = app } = {}) {
    const result = spawnSync(
      process.execPath,
      [path.join(app, "scripts/ci", gate)],
      {
        cwd,
        encoding: "utf8",
        env: {
          ...gitEnvironment,
          CI: "true",
          GITHUB_ACTIONS: "false",
          BASE_SHA: base,
          GITHUB_BASE_SHA: "",
          GITHUB_EVENT_BEFORE: "",
          ...env,
        },
      },
    );
    if (result.error) throw result.error;
    return { status: result.status, output: result.stdout + result.stderr };
  }

  return { repo, app, base, write, git, commit, run };
}

const careWrite = "await prisma.careBooking.create({ data: booking });\n";

test("monorepo lib and API additions cannot evade domain ownership", (t) => {
  const f = fixture(t);
  f.write("lib/local/care writer.ts", careWrite);
  f.write("app/api/local/(care)/route.ts", careWrite);
  f.commit();
  const result = f.run(gates[0], { cwd: f.repo });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /lib\/local\/care writer\.ts introduces care/);
  assert.match(
    result.output,
    /app\/api\/local\/\(care\)\/route\.ts introduces care/,
  );
});

test("owners and documented orchestration remain allowed", (t) => {
  const f = fixture(t);
  f.write("lib/care/command.ts", careWrite);
  f.write("app/api/care/route.ts", careWrite);
  f.write("lib/orchestration/flow.ts", careWrite);
  f.commit();
  const result = f.run(gates[0]);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /3 changed lib\/api files/);
});

test("unrelated native paths are outside the web ownership scan", (t) => {
  const f = fixture(t);
  f.write("apps/mobile/lib/native.ts", careWrite, f.repo);
  f.commit();
  const result = f.run(gates[0]);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /0 changed lib\/api files/);
});

test("touching a file does not reclassify an unchanged historical write", (t) => {
  const f = fixture(t, { files: { "lib/legacy/adapter.ts": careWrite } });
  f.write(
    "lib/legacy/adapter.ts",
    `export const label = "changed";\n${careWrite}`,
  );
  f.commit();
  const result = f.run(gates[0]);
  assert.equal(result.status, 0, result.output);
});

test("standalone application paths retain ownership protection", (t) => {
  const f = fixture(t, { monorepo: false });
  f.write("lib/local/command.ts", careWrite);
  f.commit();
  const result = f.run(gates[0]);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /introduces care aggregate writes/);
});

for (const gate of gates) {
  test(`${gate} rejects missing, zero and unavailable comparison bases in CI`, (t) => {
    const f = fixture(t);
    for (const base of ["", "0".repeat(40), "refs/heads/missing-base"]) {
      const result = f.run(gate, { env: { BASE_SHA: base } });
      assert.equal(result.status, 1, `${base || "missing"}: ${result.output}`);
      assert.match(result.output, /check FAILED/);
    }
  });

  test(`${gate} fails when a valid base has no merge ancestor`, (t) => {
    const f = fixture(t);
    const tree = f.git(["rev-parse", "HEAD^{tree}"]);
    const unrelated = f.git(["commit-tree", tree], "unrelated fixture root\n");
    const result = f.run(gate, { env: { BASE_SHA: unrelated } });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /check FAILED/);
  });

  test(`${gate} explicitly labels local checks without a comparison base`, (t) => {
    const f = fixture(t);
    const result = f.run(gate, { env: { CI: "false", BASE_SHA: "" } });
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /local|Local/);
    assert.match(result.output, /BASE_SHA/);
  });
}

test("historical SQL edits are rejected from either monorepo working directory", (t) => {
  const f = fixture(t);
  f.write(
    originalMigration,
    `${initialSql}ALTER TABLE initial_record ADD name TEXT;\n`,
  );
  f.commit();
  for (const cwd of [f.app, f.repo]) {
    const result = f.run(gates[1], { cwd });
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /Historical migration SQL changed \(M\)/);
  }
});

test("new migrations remain allowed", (t) => {
  const f = fixture(t);
  f.write(
    "prisma/migrations/20260102000000_new_table/migration.sql",
    "CREATE TABLE next_record (id INTEGER);\n",
  );
  f.commit();
  const result = f.run(gates[1]);
  assert.equal(result.status, 0, result.output);
});

test("documented repair paths stay application-relative in a monorepo", (t) => {
  const f = fixture(t);
  f.write(originalMigration, `${initialSql}-- approved repair\n`);
  f.write(
    "scripts/ci/allowed-migration-repairs.json",
    JSON.stringify({ repairs: [{ path: originalMigration }] }),
  );
  f.commit();
  const result = f.run(gates[1]);
  assert.equal(result.status, 0, result.output);
  assert.match(
    result.output,
    /ALLOW listed historical repair: prisma\/migrations/,
  );
});

test("rename-only migrations remain allowed but edited renames fail", (t) => {
  const f = fixture(t);
  const target = "prisma/migrations/20260102000000_renamed/migration.sql";
  f.write(target, initialSql);
  fs.rmSync(path.dirname(path.join(f.app, originalMigration)), {
    recursive: true,
  });
  f.commit();
  const renamed = f.run(gates[1]);
  assert.equal(renamed.status, 0, renamed.output);

  f.write(target, `${initialSql}-- changed historical body\n`);
  f.commit();
  const edited = f.run(gates[1]);
  assert.equal(edited.status, 1, edited.output);
  assert.match(edited.output, /Historical migration SQL changed/);
});

test("deleting a historical migration cannot be reported as an empty diff", (t) => {
  const f = fixture(t);
  fs.rmSync(path.dirname(path.join(f.app, originalMigration)), {
    recursive: true,
  });
  f.commit();
  const result = f.run(gates[1]);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /Historical migration SQL changed \(D\)/);
});

test("malformed migration repair evidence fails closed", (t) => {
  const f = fixture(t);
  f.write("scripts/ci/allowed-migration-repairs.json", "invalid JSON");
  f.commit();
  const result = f.run(gates[1]);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /Migration integrity check FAILED/);
});
