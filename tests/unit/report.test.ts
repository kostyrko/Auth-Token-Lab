import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it, vi } from "vitest";
import { projectReport, validateReport, validateScenario } from "../../src/contracts/report";
import at59 from "../contracts/examples/at-59.json";
import at60 from "../contracts/examples/at-60.json";
import mismatch from "../contracts/examples/mismatch.json";
import missingExp from "../contracts/examples/missing-exp.json";
import refresh from "../contracts/examples/refresh-ok.json";
import reportSchema from "../contracts/report.schema.json";
import scenarioSchema from "../contracts/scenario.schema.json";

// Both schemas resolve locally. Ajv runs only in the Node test suite.
const schema = new Ajv2020({ strictTypes: false, multipleOfPrecision: 8 });
schema.addSchema(scenarioSchema);
const conforming = schema.compile(reportSchema);

describe("v1 application contract", () => {
  it.each([at59, at60, missingExp, mismatch, refresh])("reproduces attempt $attempt", (report) => {
    expect(conforming(report)).toBe(true);
    expect(validateScenario(report.scenario)).toEqual({ ok: true, value: report.scenario });
    expect(projectReport(report.scenario, report.attempt)).toEqual({ ok: true, value: report });
    expect(validateReport(report)).toEqual({ ok: true, value: report });
  });
  it("builds a detached projection and distinguishes UNKNOWN from no requirement", () => {
    const candidate = structuredClone(missingExp);
    const result = validateReport(candidate);
    candidate.scenario.targets[0] = 10;
    expect(result).toEqual({ ok: true, value: missingExp });
    const explicit = projectReport(
      { ...missingExp.scenario, expected: "UNKNOWN", expectedSource: "USER" },
      1,
    );
    expect(explicit).toMatchObject({ ok: true, value: { verdict: "PASS", outcome: "UNKNOWN" } });
  });

  const scenario = at59.scenario;
  const input = scenario.input;
  const structurallyInvalid = [
    { ...at59, version: 2 },
    { ...at59, extra: "synthetic" },
    { ...at59, mode: "OBSERVED" },
    { ...at59, serverEvidence: "CONFIRMED" },
    { ...at59, attempt: 0 },
    { ...at59, attempt: 10001 },
    { ...at59, events: ["TIME_EVALUATED", "TIME_EVALUATED"] },
    { ...at59, outcome: "REFRESHED" },
    { ...at59, verdict: "UNASSESSED" },
    { ...at59, scenario: { ...scenario, version: 3 } },
    { ...at59, scenario: { ...scenario, targets: [1, 1] } },
    { ...at59, scenario: { ...scenario, targets: [0] } },
    { ...at59, scenario: { ...scenario, targets: [21] } },
    { ...at59, scenario: { ...scenario, targets: [] } },
    { ...at59, scenario: { ...scenario, expectedSource: "NONE" } },
    { ...at59, scenario: { ...scenario, expected: "TIMEOUT" } },
    { ...at59, scenario: { ...scenario, input: { ...input, extra: true } } },
    { ...at59, scenario: { ...scenario, input: { ...input, nbfSec: "5" } } },
    { ...at59, scenario: { ...scenario, input: { ...input, expSec: 604801 } } },
    { ...at59, scenario: { ...scenario, input: { ...input, atSec: 59.0001 } } },
    { ...refresh, scenario: { ...refresh.scenario, input: { preset: "toString" } } },
  ];
  it.each(structurallyInvalid.map((value) => [value] as const))(
    "rejects malformed structure %#",
    (value) => {
      expect(conforming(value)).toBe(false);
      expect(validateReport(value).ok).toBe(false);
    },
  );

  it.each([
    [{ ...at59, outcome: "EXPIRED" }, "INCONSISTENT_REPORT"],
    [{ ...at59, verdict: "FAIL" }, "INCONSISTENT_REPORT"],
    [{ ...at59, scenario: { ...scenario, input: { ...input, expSec: 5 } } }, "INVALID_WINDOW"],
    [{ ...refresh, events: [...refresh.events].reverse() }, "INCONSISTENT_REPORT"],
  ] as const)("rejects structurally valid but inconsistent input %#", (report, code) => {
    expect(conforming(report)).toBe(true);
    expect(validateReport(report)).toEqual({ ok: false, code });
  });

  it("rejects extra keys at every depth without echoing the field or value", () => {
    const marker = "SYNTHETIC_EXTRA";
    for (const node of ["root", "scenario", "input", "targets", "events"] as const) {
      const caseData = structuredClone(at59);
      const nodes = {
        root: caseData,
        scenario: caseData.scenario,
        input: caseData.scenario.input,
        targets: caseData.scenario.targets,
        events: caseData.events,
      };
      Object.assign(nodes[node], { [marker]: marker });
      expect(validateReport(caseData)).toEqual({ ok: false, code: "UNKNOWN_FIELD" });
    }
    expect(projectReport({ ...scenario, input: { ...input, [marker]: marker } }, 1)).toEqual({
      ok: false,
      code: "UNKNOWN_FIELD",
    });
  });

  it("does not execute getters and discards exception text", () => {
    const getter = vi.fn(() => {
      throw new Error("SYNTHETIC_EXCEPTION");
    });
    const candidate = Object.defineProperty({ ...at59 }, "events", { get: getter });
    expect(validateReport(candidate)).toEqual({ ok: false, code: "BAD_SHAPE" });
    expect(getter).not.toHaveBeenCalled();
    const broken = new Proxy(at59, { ownKeys: getter });
    expect(validateReport(broken)).toEqual({ ok: false, code: "BAD_SHAPE" });
  });

  it("supports three decimal places, limits elapsed time, rejects non-finite numbers", () => {
    for (const atSec of [0, 1.001, 60.499, 604800]) {
      const value = { ...scenario, input: { ...input, atSec } };
      expect(schema.validate(scenarioSchema.$id, value)).toBe(true);
      expect(validateScenario(value).ok).toBe(true);
    }
    for (const atSec of [-1, 0.0001, Infinity, Number.NaN, 604800.001]) {
      expect(validateScenario({ ...scenario, input: { ...input, atSec } })).toEqual({
        ok: false,
        code: "OUT_OF_RANGE",
      });
    }
  });
});
