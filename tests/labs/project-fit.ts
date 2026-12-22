// Run from the repository root with Node 26 and the project's Chromium installation.
// Each Git directory is temporary and has no commits or remotes.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempDisposableSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { JSONReport } from "@playwright/test/reporter";
import { createSuite } from "../../src/domain/suite.ts";
import { suiteArtifact } from "../../src/domain/suite-export.ts";

const compiler = resolve("node_modules/.bin/tsc");
const runner = resolve("node_modules/.bin/playwright");
const common = {
  "package.json": JSON.stringify({ private: true }),
  "tsconfig.json": JSON.stringify({
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      types: ["node"],
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      noUncheckedIndexedAccess: true,
    },
  }),
  "playwright.config.ts": `export default {
    use: {trace:"off", screenshot:"off", video:"off", offline:true},
    workers:1, retries:0,
  };`,
  "clock.ts": source("clock"),
};
function source(name: string) {
  return readFileSync(new URL(`./projects/${name}.ts`, import.meta.url), "utf8");
}

const existing = "session expires at second 60";
const other = "session is in window at second 59";
const newCase = "Client · atExpiry";
const sampleA = {
  ...common,
  "AGENTS.md": "Use the standard Playwright page. Reuse an existing boundary test.",
  "session.spec.ts": source("standard"),
};
const sampleB = {
  ...common,
  "AGENTS.md": "Reuse the sessionPage fixture and Page Object. Keep locators in the Page Object.",
  "session.ts": source("session"),
  "session.spec.ts": source("existing"),
};

function initialize(cwd: string, files: Record<string, string>) {
  execFileSync("git", ["init", "--quiet", "--template="], { cwd, env: { PATH: process.env.PATH } });
  symlinkSync(resolve("node_modules"), join(cwd, "node_modules"), "dir");
  for (const [file, body] of Object.entries(files)) writeFileSync(join(cwd, file), body);
}

function unchanged(cwd: string, files: Record<string, string>) {
  for (const [file, body] of Object.entries(files)) {
    assert.equal(
      readFileSync(join(cwd, file), "utf8") === body,
      true,
      `Unexpected edit to ${file}`,
    );
  }
  const created = readdirSync(cwd).filter((name) => name.endsWith(".spec.ts"));
  assert.deepEqual(
    created.sort(),
    Object.keys(files)
      .filter((name) => name.endsWith(".spec.ts"))
      .sort(),
  );
}

function time(action: () => void) {
  const start = performance.now();
  action();
  return Number((performance.now() - start).toFixed(2));
}

function compile(cwd: string) {
  return time(() => execFileSync(compiler, ["--project", "."], { cwd }));
}

function check(cwd: string, titles: string[], failure?: string, list = false) {
  return time(() => {
    const args = ["test", "--reporter=json"];
    if (list) args.push("--list");
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith("PLAYWRIGHT_JSON_OUTPUT")),
    );
    const result = spawnSync(runner, args, { cwd, env, encoding: "utf8", timeout: 60_000 });
    assert.equal(result.status, failure ? 1 : 0, result.stderr);
    const report: JSONReport = JSON.parse(result.stdout);
    assert.equal(report.errors.length, 0);
    const specs = report.suites.flatMap((suite) => suite.specs);
    assert.deepEqual(specs.map((row) => row.title).sort(), [...titles].sort());
    if (list) return;
    for (const spec of specs) {
      assert.equal(spec.tests.length, 1);
      const results = spec.tests[0]?.results;
      assert.equal(results?.length, 1);
      const observation = results?.[0];
      if (failure && spec.title === titles[1]) {
        assert.equal(observation?.status, "failed");
        assert.ok(observation.error?.message?.includes(failure));
      } else {
        assert.equal(observation?.status, "passed");
      }
    }
  });
}

// Project-specific glue. The helper supplies the stimulus only.
// The existing page object reads the UI without access to the expected value.
const adapter = `import { readFileSync } from "node:fs";
import { test as project } from "./session";
import { registerCases, type AuthLabFixtures } from "./helper";

const test = project.extend<AuthLabFixtures>({
  authLab: async ({ sessionPage }, use) => {
    await use({
      Client: async ({ id, input }) => {
        if (id !== "atExpiry" || !input) throw new Error("Unmapped stimulus");
        return sessionPage.observeAt(input.atSec);
      },
    });
  },
});
registerCases(test, JSON.parse(readFileSync("suite.json", "utf8")));
`;

function artifacts(state: "reviewed" | "no adapter" | "no criterion" | "draft") {
  const suite = createSuite();
  suite.select("atExpiry", true);
  if (state === "no adapter") suite.edit("atExpiry", "API", "EXPIRED", "FIXTURE");
  if (state === "no criterion") suite.edit("atExpiry", "Client", null, "NONE");
  if (state !== "draft") suite.confirm("atExpiry");
  const input = { version: 1, revision: suite.revision, cases: suite.selected };
  const json = suiteArtifact(input, "JSON");
  const helper = suiteArtifact(input, "Playwright TypeScript");
  assert.ok(json && helper);
  return { "suite.json": json, "helper.ts": helper, "boundary.spec.ts": adapter };
}

function standard() {
  using dir = mkdtempDisposableSync(join(tmpdir(), "atl-standard-"));
  const cwd = dir.path;
  initialize(cwd, sampleA);
  const review = check(cwd, [existing], undefined, true);
  const before = compile(cwd);
  const run = check(cwd, [existing]);
  unchanged(cwd, sampleA);
  const after = check(cwd, [existing], undefined, true);
  return { review, compile: before, run, after };
}

function custom() {
  using dir = mkdtempDisposableSync(join(tmpdir(), "atl-pom-"));
  const cwd = dir.path;
  initialize(cwd, sampleB);
  const review = check(cwd, [other], undefined, true);
  const baselineCompile = compile(cwd);
  const baseline = check(cwd, [other]);
  const adapt = time(() => {
    for (const [name, value] of Object.entries(artifacts("reviewed"))) {
      writeFileSync(join(cwd, name), value, { flag: "wx" });
    }
  });
  const both = [other, newCase];
  const after = check(cwd, both, undefined, true);
  const newCompile = compile(cwd);
  const run = check(cwd, both);

  const clock = sampleB["clock.ts"];
  const broken = clock.replace("elapsed >= 60", "elapsed > 60");
  assert.notEqual(clock, broken);
  writeFileSync(join(cwd, "clock.ts"), broken);
  const mutation = check(cwd, both, "Unexpected outcome for atExpiry");
  writeFileSync(join(cwd, "clock.ts"), clock);
  const recovered = check(cwd, both);

  const setCases = (state: Parameters<typeof artifacts>[0]) => {
    writeFileSync(join(cwd, "suite.json"), artifacts(state)["suite.json"]);
  };
  setCases("no adapter");
  const noAdapter = check(cwd, [other, "API · atExpiry"], "DRAFT · missing project adapter");
  setCases("no criterion");
  const noCriterion = check(cwd, both, "DRAFT · confirm an expectation");
  setCases("draft");
  const unconfirmed = check(cwd, both, "DRAFT · confirm an expectation");
  setCases("reviewed");
  unchanged(cwd, { ...sampleB, ...artifacts("reviewed") });
  return {
    review,
    baselineCompile,
    baseline,
    adapt,
    after,
    compile: newCompile,
    run,
    mutation,
    recovered,
    noAdapter,
    noCriterion,
    unconfirmed,
  };
}

const ms = { standard: standard(), custom: custom() };
console.log("Standard · existing case passed and no duplicate was added.");
console.log("Custom · two passed, only the boundary failed after mutation, then two passed.");
console.log("Missing adapter, missing criterion and unconfirmed criterion each failed as drafts.");
console.log(JSON.stringify({ ms }, null, 2));
