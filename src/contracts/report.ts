import { evaluateTime, isTime, type TimeClaims, type TimeStatus } from "../domain/time";

export const errors = [
  "BAD_SHAPE",
  "UNKNOWN_FIELD",
  "UNSUPPORTED_VERSION",
  "OUT_OF_RANGE",
  "INVALID_WINDOW",
  "INCONSISTENT_REPORT",
  "STALE_PREVIEW",
  "COPY_DENIED",
] as const;
export type ContractError = (typeof errors)[number];
export type Result<T> = { ok: true; value: T } | { ok: false; code: ContractError };

export const timeOutcomes = ["NOT_YET", "IN_WINDOW", "EXPIRED", "UNKNOWN"] as const;
export const httpSequences = {
  DENIED_401: { events: ["HTTP_401"], outcome: "UNAUTHORIZED" },
  DENIED_403: { events: ["HTTP_403"], outcome: "FORBIDDEN_UNKNOWN" },
  DENIED_SCOPE: { events: ["HTTP_403", "INSUFFICIENT_SCOPE"], outcome: "INSUFFICIENT_SCOPE" },
  REFRESH_OK: { events: ["HTTP_401", "REFRESH_200", "RETRY_200"], outcome: "REFRESHED" },
  REFRESH_DENIED: { events: ["HTTP_401", "REFRESH_401"], outcome: "SIGN_IN_REQUIRED" },
  REFRESH_TIMEOUT: { events: ["HTTP_401", "REFRESH_TIMEOUT"], outcome: "TIMEOUT" },
} as const;
export type Preset = keyof typeof httpSequences;
type HttpSequence = (typeof httpSequences)[Preset];
export type Outcome = TimeStatus | HttpSequence["outcome"];
export const httpOutcomes = Object.values(httpSequences).map((s) => s.outcome);
export type TimeInput = { nbfSec: number | null; expSec: number | null; atSec: number };
export type Scenario = {
  version: 1;
  targets: number[];
  expectedSource: "USER" | "FIXTURE" | "NONE";
  expected: Outcome | null;
} & ({ kind: "TIME"; input: TimeInput } | { kind: "HTTP"; input: { preset: Preset } });
export type Report = {
  version: 1;
  attempt: number;
  mode: "SIMULATION";
  serverEvidence: "NOT_OBSERVED";
  scenario: Scenario;
  outcome: Outcome;
  events: ("TIME_EVALUATED" | HttpSequence["events"][number])[];
  verdict: "PASS" | "FAIL" | "UNASSESSED";
};

class Invalid {
  readonly code: ContractError;
  constructor(code: ContractError) {
    this.code = code;
  }
}

function requireField(condition: unknown, code: ContractError = "BAD_SHAPE"): asserts condition {
  if (!condition) throw new Invalid(code);
}

// Never return exception messages, unknown keys or the incoming object.
function checked<T>(read: () => T): Result<T> {
  try {
    return { ok: true, value: read() };
  } catch (error) {
    return { ok: false, code: error instanceof Invalid ? error.code : "BAD_SHAPE" };
  }
}

function record(value: unknown, keys: string[]) {
  requireField(typeof value === "object" && value !== null && !Array.isArray(value));
  const proto = Object.getPrototypeOf(value);
  requireField(proto === Object.prototype || proto === null);
  const fields = Reflect.ownKeys(value);
  requireField(
    fields.every((k) => typeof k === "string" && keys.includes(k)),
    "UNKNOWN_FIELD",
  );
  requireField(fields.length === keys.length);
  const output: Record<string, unknown> = {};
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    requireField(descriptor?.enumerable && "value" in descriptor);
    output[key] = descriptor.value;
  }
  return output;
}

function list(value: unknown, limit: number): unknown[] {
  requireField(Array.isArray(value));
  requireField(value.length >= 1 && value.length <= limit, "OUT_OF_RANGE");
  requireField(Reflect.ownKeys(value).length === value.length + 1, "UNKNOWN_FIELD");
  const items: unknown[] = [];
  for (let i = 0; i < value.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(value, i);
    requireField(slot?.enumerable && "value" in slot);
    items.push(slot.value);
  }
  return items;
}

function ordinal(n: unknown, max: number) {
  requireField(typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= max, "OUT_OF_RANGE");
  return n;
}

function offset(n: unknown) {
  requireField(isTime(n) && n <= 604800, "OUT_OF_RANGE");
  return n;
}

function scenarioFrom(value: unknown): Scenario {
  const { version, targets, kind, input, expected, expectedSource } = record(value, [
    "version",
    "targets",
    "kind",
    "input",
    "expected",
    "expectedSource",
  ]);
  requireField(version === 1, "UNSUPPORTED_VERSION");
  const ids = list(targets, 20).map((n) => ordinal(n, 20));
  requireField(new Set(ids).size === ids.length);
  requireField(
    expectedSource === "NONE" || expectedSource === "USER" || expectedSource === "FIXTURE",
  );
  requireField((expected === null) === (expectedSource === "NONE"));
  const allowed: readonly Outcome[] = kind === "TIME" ? timeOutcomes : httpOutcomes;
  const expectation = expected === null ? null : allowed.find((outcome) => outcome === expected);
  requireField(expectation !== undefined);
  const common: Pick<Scenario, "version" | "targets" | "expected" | "expectedSource"> = {
    version: 1,
    targets: ids,
    expected: expectation,
    expectedSource,
  };
  if (kind === "TIME") {
    const raw = record(input, ["nbfSec", "expSec", "atSec"]);
    const nbfSec = raw.nbfSec === null ? null : offset(raw.nbfSec);
    const expSec = raw.expSec === null ? null : offset(raw.expSec);
    const atSec = offset(raw.atSec);
    requireField(nbfSec === null || expSec === null || nbfSec < expSec, "INVALID_WINDOW");
    return { ...common, kind, input: { nbfSec, expSec, atSec } };
  }
  requireField(kind === "HTTP");
  const { preset } = record(input, ["preset"]);
  requireField(typeof preset === "string" && Object.hasOwn(httpSequences, preset));
  return { ...common, kind, input: { preset: preset as Preset } };
}

export function validateScenario(input: unknown) {
  return checked(() => scenarioFrom(input));
}

function evaluate(scenario: Scenario): Pick<Report, "events" | "outcome"> {
  if (scenario.kind === "HTTP") {
    const sequence = httpSequences[scenario.input.preset];
    return { outcome: sequence.outcome, events: [...sequence.events] };
  }
  const { nbfSec, expSec, atSec } = scenario.input;
  const dates: TimeClaims = {};
  if (nbfSec !== null) dates.nbf = nbfSec;
  if (expSec !== null) dates.exp = expSec;
  const { status } = evaluateTime(atSec, dates);
  requireField(status !== "INVALID_INPUT", "INVALID_WINDOW");
  return { outcome: status, events: ["TIME_EVALUATED"] };
}

function reportFrom(input: unknown, attempt: unknown): Report {
  const scenario = scenarioFrom(input);
  const { outcome, events } = evaluate(scenario);
  const verdict =
    scenario.expected === null ? "UNASSESSED" : scenario.expected === outcome ? "PASS" : "FAIL";
  return {
    version: 1,
    attempt: ordinal(attempt, 10000),
    mode: "SIMULATION",
    serverEvidence: "NOT_OBSERVED",
    scenario,
    outcome,
    events,
    verdict,
  };
}

export function projectReport(scenario: unknown, attempt: number) {
  return checked(() => reportFrom(scenario, attempt));
}

/** Accept only a consistent report and return a newly projected copy. */
export function validateReport(input: unknown) {
  return checked(() => {
    const raw = record(input, [
      "version",
      "attempt",
      "mode",
      "serverEvidence",
      "scenario",
      "outcome",
      "events",
      "verdict",
    ]);
    requireField(raw.version === 1, "UNSUPPORTED_VERSION");
    requireField(raw.mode === "SIMULATION" && raw.serverEvidence === "NOT_OBSERVED");
    const report = reportFrom(raw.scenario, raw.attempt);
    const events = list(raw.events, 3);
    requireField(
      raw.outcome === report.outcome &&
        raw.verdict === report.verdict &&
        events.length === report.events.length &&
        events.every((event, index) => event === report.events[index]),
      "INCONSISTENT_REPORT",
    );
    return report;
  });
}
