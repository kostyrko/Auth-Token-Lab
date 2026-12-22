import { describe, expect, it } from "vitest";
import { projectReport, validateReport } from "../../src/contracts/report";
import refresh from "../contracts/examples/refresh-ok.json";

describe("synthetic HTTP sequences", () => {
  it.each([
    ["DENIED_401", "UNAUTHORIZED", ["HTTP_401"]],
    ["DENIED_403", "FORBIDDEN_UNKNOWN", ["HTTP_403"]],
    ["DENIED_SCOPE", "INSUFFICIENT_SCOPE", ["HTTP_403", "INSUFFICIENT_SCOPE"]],
    ["REFRESH_OK", "REFRESHED", ["HTTP_401", "REFRESH_200", "RETRY_200"]],
    ["REFRESH_DENIED", "SIGN_IN_REQUIRED", ["HTTP_401", "REFRESH_401"]],
    ["REFRESH_TIMEOUT", "TIMEOUT", ["HTTP_401", "REFRESH_TIMEOUT"]],
  ] as const)("keeps %s events ordered and finite", (preset, outcome, events) => {
    const scenario = { ...refresh.scenario, input: { preset }, expected: outcome };
    const sample = { ...refresh, scenario, events, outcome };
    expect(projectReport(scenario, 5)).toEqual({ ok: true, value: sample });
    expect(validateReport(sample)).toEqual({ ok: true, value: sample });
    expect(validateReport({ ...sample, events: [...events, "RETRY_200"] }).ok).toBe(false);
    if (events.length > 1)
      expect(validateReport({ ...sample, events: [...events].reverse() })).toEqual({
        ok: false,
        code: "INCONSISTENT_REPORT",
      });
  });
  it("does not infer the result from a requirement", () => {
    expect(
      projectReport({ ...refresh.scenario, expected: "TIMEOUT", expectedSource: "USER" }, 1),
    ).toMatchObject({ ok: true, value: { outcome: "REFRESHED", verdict: "FAIL" } });
    expect(
      projectReport({ ...refresh.scenario, expected: null, expectedSource: "NONE" }, 2),
    ).toMatchObject({ ok: true, value: { outcome: "REFRESHED", verdict: "UNASSESSED" } });
  });
});
