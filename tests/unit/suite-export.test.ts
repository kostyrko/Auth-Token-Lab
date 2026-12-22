import { execFileSync } from "node:child_process";
import { mkdtempDisposableSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { caseIds, createSuite } from "../../src/domain/suite";
import { formats, suiteArtifact } from "../../src/domain/suite-export";

function input() {
  const suite = createSuite();
  suite.select("atExpiry", true);
  suite.confirm("atExpiry");
  return { version: 1, revision: suite.revision, cases: suite.selected };
}

it("exports full plans under 8 KiB without URLs and keeps TypeScript separate", () => {
  const suite = createSuite();
  for (const id of caseIds) suite.select(id, true);
  const data = { version: 1, revision: suite.revision, cases: suite.selected };
  for (const format of formats) {
    const text = suiteArtifact(data, format);
    if (!text) throw new Error("Missing draft");
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(8192);
    expect(text.includes("://")).toBe(false);
  }
  expect(suiteArtifact(data, "Playwright TypeScript")).toBe(
    suiteArtifact(input(), "Playwright TypeScript"),
  );
  const projected = JSON.parse(suiteArtifact(data, "JSON") ?? "null");
  expect(projected.cases).toHaveLength(16);
  expect(projected.cases[1]).toEqual({
    id: "atExpiry",
    confirmed: false,
    layer: "Client",
    expected: "EXPIRED",
    source: "FIXTURE",
    input: { atSec: 60, expSec: 60, nbfSec: 5 },
  });
  expect(suiteArtifact(input(), "Markdown")).toContain("Expected EXPIRED from FIXTURE");
  expect(suiteArtifact(data, "AI prompt")).toContain("Do not assert or run unconfirmed cases.");
});

it("rejects foreign fields, type substitutions, invalid authority and duplicate cases", () => {
  const draft = input();
  const [row] = draft.cases;
  const marker = "synthetic-private-marker";
  const invalid = [
    { ...draft, extra: marker },
    { ...draft, version: 2 },
    { ...draft, revision: 0 },
    { ...draft, cases: [] },
    {
      ...draft,
      cases: Object.defineProperty([], 0, {
        enumerable: true,
        get: () => {
          throw new Error("Untrusted accessor reached");
        },
      }),
    },
    { ...draft, cases: [row, row] },
    ...[
      { id: marker },
      { layer: marker },
      { source: marker },
      { expected: marker },
      { confirmed: 1 },
      { expected: null, source: "NONE" },
      { source: "NONE" },
      { alias: marker },
      { expected: "IN_WINDOW", source: "FIXTURE" },
    ].map((edit) => ({ ...draft, cases: [{ ...row, ...edit }] })),
  ];
  for (const format of formats)
    for (const bad of invalid) expect(suiteArtifact(bad, format) === null).toBe(true);
});

it("type-checks the actual Playwright draft with a local fixture contract", () => {
  const draft = suiteArtifact(input(), "Playwright TypeScript");
  if (!draft) throw new Error("Missing template");
  using folder = mkdtempDisposableSync(join(tmpdir(), "atl-compile-"));
  symlinkSync(resolve("node_modules"), join(folder.path, "node_modules"), "dir");
  writeFileSync(join(folder.path, "helper.ts"), draft);
  writeFileSync(
    join(folder.path, "usage.ts"),
    [
      'import {test as base} from "@playwright/test";',
      'import {registerCases, type AuthLabFixtures} from "./helper";',
      "const test=base.extend<AuthLabFixtures>({authLab:async({page},use)=>{",
      "  await use({Client:async()=>page.title()});",
      "}});",
      `registerCases(test, ${suiteArtifact(input(), "JSON")});`,
    ].join("\n"),
  );
  writeFileSync(
    join(folder.path, "tsconfig.json"),
    JSON.stringify({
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
  );
  execFileSync(resolve("node_modules/.bin/tsc"), ["--project", folder.path], { cwd: folder.path });
});
