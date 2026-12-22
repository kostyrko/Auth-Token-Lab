import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempDisposableSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { JSONReport } from "@playwright/test/reporter";

using trial = mkdtempDisposableSync(join(tmpdir(), "atl-clock-"));
for (const name of [
  "package.json",
  "tsconfig.json",
  "vite.config.ts",
  "playwright.config.ts",
  "scripts",
  "popup.html",
  "public",
  "src",
  "tests",
]) {
  cpSync(name, join(trial.path, name), { recursive: true });
}
symlinkSync(realpathSync("node_modules"), join(trial.path, "node_modules"), "junction");

const file = join(trial.path, "src/domain/time/index.ts");
assert.equal(
  realpathSync(file),
  join(realpathSync(trial.path), "src/domain/time/index.ts"),
  "Mutation target must be an ordinary file within the temporary copy",
);
const source = readFileSync(file, "utf8");
const check = "nowSec >= exp";
assert.equal(source.split(check).length, 2, "Expected a single expiry check");
const mutant = source.replace(check, "nowSec > exp");

function run(...args: string[]) {
  return spawnSync(process.execPath, args, { cwd: trial.path, encoding: "utf8", timeout: 120_000 });
}

function verify(code: string, changed: boolean) {
  writeFileSync(file, code);
  assert.equal(run("node_modules/vite/bin/vite.js", "build").status, 0, "Copy build failed");
  assert.equal(run("scripts/check-build.ts").status, 0, "Package checks failed");
  const result = run(
    "node_modules/@playwright/test/cli.js",
    "test",
    "--project=ui",
    "--project=extension",
    "--grep",
    "QA-16 exact expiry",
    "--reporter=json",
    "--workers=1",
  );
  assert.equal(result.status, changed ? 1 : 0, "Unexpected Playwright exit status");
  const report: JSONReport = JSON.parse(result.stdout);
  assert.equal(report.errors.length, 0);
  const tests = report.suites.flatMap((s) => s.specs.flatMap((spec) => spec.tests));
  assert.deepEqual(tests.map((t) => t.projectName).sort(), ["extension", "ui"]);
  for (const test of tests) {
    assert.equal(test.results.length, 1);
    const [attempt] = test.results;
    assert.equal(attempt?.status, changed ? "failed" : "passed");
    if (changed) {
      const error = attempt?.error?.message ?? "";
      assert(
        error.includes("QA16_AT_60") && error.includes("EXPIRED") && error.includes("IN_WINDOW"),
        "Unexpected failure outside the exact expiry check",
      );
    }
    console.log(`${test.projectName} · ${changed ? "FAIL as expected at T+60" : "PASS"}`);
  }
}

verify(source, false);
verify(mutant, true);
verify(source, false);
