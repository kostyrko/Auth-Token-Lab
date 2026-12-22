import { type Report, type Result, validateReport } from "./report";

export type ExportFormat = "json" | "prompt";
type Clock = { wall: number; elapsed: number };
export type Preview = Readonly<{
  attempt: number;
  format: ExportFormat;
  revision: number;
  wall: number;
  elapsed: number;
  text: string;
}>;

function prompt(report: Report) {
  const { scenario, events, outcome } = report;
  const { targets, expected, expectedSource } = scenario;
  const names =
    targets.length === 1
      ? `Target ${targets[0]}`
      : `Targets ${targets.slice(0, -1).join(", ")} and ${targets.at(-1)}`;
  const seconds = (value: number | null) => (value === null ? "unknown" : `${value} s`);
  const detail =
    scenario.kind === "TIME"
      ? `Start ${seconds(scenario.input.nbfSec)}. Expiry ${seconds(scenario.input.expSec)}. Evaluate at ${scenario.input.atSec} s.`
      : `Preset ${scenario.input.preset}. Events in order are ${events.join(", ")}.`;
  const criterion =
    expected === null
      ? "No expectation. Ask for an independent requirement before adding assertions."
      : `Expected ${expected} from ${expectedSource}.`;
  return [
    "Review existing Playwright tests and project instructions before proposing changes.",
    "Reuse local fixtures and avoid duplicate coverage. Use only synthetic data.",
    `Scenario ${scenario.kind}. ${names}. ${detail}`,
    `${criterion} Simulator outcome ${outcome}.`,
    "No server evidence. Do not infer backend behaviour.",
    "Propose the smallest regression test and explain what remains unverified.",
  ].join("\n");
}

function clock(): Clock {
  return { wall: Date.now(), elapsed: performance.now() };
}

/** The formatter only sees a detached, allowlisted v1 report. */
export function previewReport(
  raw: unknown,
  format: ExportFormat,
  revision: number,
  now: Clock = clock(),
): Result<Preview> {
  const result = validateReport(raw);
  if (!result.ok) return result;
  if (format !== "json" && format !== "prompt") return { ok: false, code: "BAD_SHAPE" };
  const report = result.value;
  const text = format === "json" ? JSON.stringify(report, null, 2) : prompt(report);
  if (new TextEncoder().encode(text).byteLength > 8192) return { ok: false, code: "OUT_OF_RANGE" };
  return {
    ok: true,
    value: Object.freeze({
      attempt: report.attempt,
      format,
      revision,
      text,
      wall: now.wall,
      elapsed: now.elapsed,
    }),
  };
}

// Suspend can pause a monotonic clock. Reject wall-clock changes backwards, too.
export function isCurrent(
  preview: Preview,
  latest: unknown,
  revision: number,
  now: Clock = clock(),
) {
  const inWindow = (age: number) => age >= 0 && age < 60_000;
  if (
    preview.revision !== revision ||
    !inWindow(now.wall - preview.wall) ||
    !inWindow(now.elapsed - preview.elapsed)
  )
    return false;
  const next = previewReport(latest, preview.format, revision, now);
  return next.ok && next.value.attempt === preview.attempt && next.value.text === preview.text;
}
