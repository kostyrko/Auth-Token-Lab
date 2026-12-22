import { caseIds, catalog } from "./suite.ts";

// Only the constant specification is compiled into the template.
// The reviewed suite travels as a separate JSON document.
export function playwrightDraft() {
  const rules = Object.fromEntries(
    caseIds.map((id) => [id, [catalog[id].input, catalog[id].options]]),
  );
  return `// DRAFT · Save as a helper, then register with your reviewed suite JSON.
// Supply project-owned fixtures for each layer. Do not use page clocks as API evidence.
import { expect, type TestType } from "@playwright/test";

type Layer = "Client" | "API" | "E2E";
type Clock = { atSec: number; nbfSec: number; expSec: number | null };
type Stimulus = { id: string; input: Clock | null };
type Case = Stimulus & {
  layer: Layer;
  source: "USER" | "FIXTURE" | "NONE";
  confirmed: boolean;
  expected: string | null;
};
export type AuthLabFixtures = {
  authLab: Partial<Record<Layer, (stimulus: Stimulus) => Promise<string>>>;
};

const allowed: Record<string, [Clock | null, string[]]> = ${JSON.stringify(rules)};

function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === "object" && !!value && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function reviewedCases(suite: unknown): Case[] {
  const invalid = new Error("DRAFT · invalid suite");
  if (!exact(suite, ["version", "revision", "cases"]) || suite.version !== 1 ||
      !Number.isSafeInteger(suite.revision) || Number(suite.revision) < 1 ||
      !Array.isArray(suite.cases) || !suite.cases.length || suite.cases.length > 16) throw invalid;
  const seen = new Set<string>();
  for (const row of suite.cases) {
    if (!exact(row, ["id", "layer", "input", "source", "expected", "confirmed"]) ||
        typeof row.id !== "string" || !Object.hasOwn(allowed, row.id) || seen.has(row.id) ||
        typeof row.layer !== "string" || !["Client", "API", "E2E"].includes(row.layer) ||
        typeof row.confirmed !== "boolean") throw invalid;
    seen.add(row.id);
    const rule = allowed[row.id];
    if (!rule) throw invalid;
    const [clock, options] = rule;
    if (clock === null ? row.input !== null :
        !exact(row.input, ["atSec", "nbfSec", "expSec"]) ||
        row.input.atSec !== clock.atSec || row.input.expSec !== clock.expSec ||
        row.input.nbfSec !== clock.nbfSec) throw invalid;
    if (row.expected === null ? row.source !== "NONE" || row.confirmed :
        typeof row.expected !== "string" || !options.includes(row.expected) ||
        (row.source !== "USER" && !(row.source === "FIXTURE" && row.expected === options[0]))) {
      throw invalid;
    }
  }
  return suite.cases as Case[];
}

export function registerCases<T extends AuthLabFixtures, W extends object>(
  test: TestType<T, W>,
  suite: unknown,
) {
  for (const { id, input, layer, confirmed, expected } of reviewedCases(suite)) {
    test(layer + " · " + id, async ({ authLab }) => {
      if (!confirmed || expected === null) throw new Error("DRAFT · confirm an expectation");
      const observe = authLab?.[layer];
      if (typeof observe !== "function") throw new Error("DRAFT · missing project adapter");
      const actual = await observe({ id, input });
      expect(actual === expected, "Unexpected outcome for " + id).toBe(true);
    });
  }
}
`;
}
