import { describe, expect, it } from "vitest";
import { type ExportFormat, isCurrent, previewReport } from "../../src/contracts/export";
import at59 from "../contracts/examples/at-59.json";
import at60 from "../contracts/examples/at-60.json";
import mismatch from "../contracts/examples/mismatch.json";
import missing from "../contracts/examples/missing-exp.json";
import refresh from "../contracts/examples/refresh-ok.json";

const start = { wall: 1_000_000, elapsed: 50 };
function preview(data: unknown, format: ExportFormat = "prompt") {
  const result = previewReport(data, format, 5, start);
  if (!result.ok) throw new Error(result.code);
  return result.value;
}

describe("QA-33 confirmed exports", () => {
  it.each([at59, at60, missing, mismatch, refresh])(
    "matches v1 JSON, attempt $attempt",
    (report) => {
      const ticket = preview(report, "json");
      expect(JSON.parse(ticket.text)).toStrictEqual(report);
      expect(ticket.attempt).toBe(report.attempt);
      expect(new TextEncoder().encode(ticket.text).length).toBeLessThanOrEqual(8192);
    },
  );

  it("matches the controlled prompt, with no trailing newline", () => {
    expect(
      preview(at60).text,
    ).toBe(`Review existing Playwright tests and project instructions before proposing changes.
Reuse local fixtures and avoid duplicate coverage. Use only synthetic data.
Scenario TIME. Targets 1 and 2. Start 5 s. Expiry 60 s. Evaluate at 60 s.
Expected EXPIRED from FIXTURE. Simulator outcome EXPIRED.
No server evidence. Do not infer backend behaviour.
Propose the smallest regression test and explain what remains unverified.`);
  });
  it("keeps mismatches distinct from missing criteria and HTTP sequences", () => {
    expect(preview(mismatch).text).toContain(
      "Expected IN_WINDOW from FIXTURE. Simulator outcome EXPIRED.",
    );
    expect(preview(refresh).text).toContain(
      "Scenario HTTP. Target 1. Preset REFRESH_OK. Events in order are HTTP_401, REFRESH_200, RETRY_200.",
    );
    expect(preview(missing).text).toContain("No expectation. Ask for an independent requirement");
    expect(preview(missing).text).toContain("Expiry unknown.");
    expect(preview(missing).text).not.toMatch(/PASS|Expected UNKNOWN/);
  });
  it.each(["json", "prompt"] as const)(
    "rejects unknown fields and forged results without reflection in %s",
    (format) => {
      for (const bad of [
        { ...at60, alias: "QA33_MARKER" },
        {
          ...at60,
          scenario: { ...at60.scenario, input: { ...at60.scenario.input, token: "QA33_MARKER" } },
        },
        { ...at60, scenario: { ...at60.scenario, cookie: "QA33_MARKER" } },
        { ...at60, scenario: { ...at60.scenario, targets: [1, "QA33_MARKER"] } },
        { ...refresh, scenario: { ...refresh.scenario, input: { preset: "QA33_MARKER" } } },
        { ...at60, mode: "QA33_MARKER" },
        { ...at60, outcome: "QA33_MARKER" },
        { ...missing, verdict: "PASS" },
        { ...refresh, events: [...refresh.events].reverse() },
      ]) {
        const result = previewReport(bad, format, 5, start);
        expect(result.ok).toBe(false);
        expect(JSON.stringify(result)).not.toContain("QA33_MARKER");
      }
    },
  );
  it("expires at 60 seconds, after suspend, or if the wall clock goes backwards", () => {
    const pass = preview(at60);
    for (const delta of [0, 59_999, 60_000, 60_001, -1]) {
      const current = delta >= 0 && delta < 60_000;
      expect(isCurrent(pass, at60, 5, { ...start, wall: start.wall + delta })).toBe(current);
      expect(isCurrent(pass, at60, 5, { ...start, elapsed: start.elapsed + delta })).toBe(current);
    }
  });
  it.each(["json", "prompt"] as const)(
    "invalidates stale %s on change and keeps the original projection frozen",
    (format) => {
      const input = structuredClone(at60);
      const ticket = preview(input, format);
      expect(Object.isFrozen(ticket)).toBe(true);
      expect(isCurrent(ticket, input, 6, start)).toBe(false);
      expect(isCurrent(ticket, { ...input, attempt: 7 }, 5, start)).toBe(false);
      expect(isCurrent(ticket, { ...mismatch, attempt: input.attempt }, 5, start)).toBe(false);
      expect(isCurrent(ticket, null, 5, start)).toBe(false);
      input.scenario.targets[0] = 10;
      expect(isCurrent(ticket, input, 5, start)).toBe(false);
      expect(isCurrent(ticket, at60, 5, start)).toBe(true);
    },
  );
});
