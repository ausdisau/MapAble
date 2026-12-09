import { execFileSync } from "node:child_process";
import path from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");

describe("readiness evidence consistency", () => {
  it("passes on the current repository tip", () => {
    const out = execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        path.join(ROOT, "scripts/ci/check-readiness-evidence-consistency.ts"),
      ],
      { cwd: ROOT, encoding: "utf8" },
    );
    expect(out).toMatch(/passed/i);
  });
});
