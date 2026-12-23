import { errors, httpSequences, timeOutcomes } from "../contracts/report";

export const historyLimit = 200;

const shared = ["CANCELLED", "COPY_DENIED"];
const tokenCodes = [...shared, "COPY_OK", "EXPIRING", "REMOVED", "SNAPSHOT"];
const previewCodes = [...shared, "PREVIEWED", "COPIED"];
const httpCodes = Object.values(httpSequences).flatMap(({ events, outcome }) => [
  ...events,
  outcome,
]);

// Each caller supplies a code, a source and optionally an attempt number. No payload is accepted.
const permitted = {
  APIs: new Set([
    "Read",
    "Pause",
    "Resume",
    "Stop",
    "Rename",
    "Added",
    "Reassign required",
    "Unavailable",
    "Denied",
    "Timeout",
    "Read failed",
    "Context lost",
  ]),
  Manual: new Set([...tokenCodes, "ASSIGNED", "INVALID_TOKEN", "REVEALED", "STALE_ASSIGNMENT"]),
  Captured: new Set([
    "COPY_OK",
    "COPY_DENIED",
    "EXPIRING",
    "REVEALED",
    "REMOVED",
    "CAPTURE_ON",
    "CAPTURE_OFF",
    "CAPTURE_PAUSED",
    "CAPTURE_RESUMED",
    "RENEWAL",
    "AUTO_COPY_ON",
    "AUTO_COPY_OFF",
  ]),
  Site: new Set(["COPY_OK", "COPY_DENIED", "REVEALED", "SITE_CHANGED", "SITE_RESTORED"]),
  Demo: new Set([
    ...tokenCodes,
    "REVEALED",
    "PREVIEWED",
    "INJECTED",
    "RESTORED",
    "RESTORE_CONFLICT",
    "STALE_PREVIEW",
  ]),
  Simulation: new Set([
    ...previewCodes,
    ...timeOutcomes,
    ...httpCodes,
    "TIME_EVALUATED",
    "PASS",
    "FAIL",
    "UNASSESSED",
  ]),
  Export: new Set([...previewCodes, ...errors]),
};
type Source = keyof typeof permitted;
export const historySources = Object.keys(permitted);

function isSource(input: string): input is Source {
  return typeof input === "string" && Object.hasOwn(permitted, input);
}

export type HistoryEvent = Readonly<{
  seq: number;
  relativeMs: number;
  attempt: number;
  scope: "Local" | "Report" | "API";
  source: Source;
  code: string;
}>;

// Use a separate number space for standalone actions so a copy never joins simulation #1.
export class SessionHistory {
  #entries: HistoryEvent[] = [];
  #clock: () => number;
  #started: number;

  constructor(clock: () => number) {
    this.#clock = clock;
    this.#started = clock();
  }

  get size() {
    return this.#entries.length;
  }

  room(count: number) {
    return Number.isInteger(count) && count > 0 && this.size + count <= historyLimit;
  }

  audit(...event: [code: string, source?: string, attempt?: number]) {
    const [code, source = "Manual", attempt] = event;
    if (
      event.length > 3 ||
      !this.room(1) ||
      !isSource(source) ||
      typeof code !== "string" ||
      !permitted[source].has(code)
    )
      return false;
    if (attempt !== undefined && (!Number.isInteger(attempt) || attempt < 1 || attempt > 10000))
      return false;
    const seq = this.size + 1;
    const scope = attempt === undefined ? "Local" : source === "APIs" ? "API" : "Report";
    if (scope === "Report" && source !== "Simulation" && source !== "Export") return false;
    const elapsed = Math.floor(this.#clock() - this.#started);
    if (!Number.isSafeInteger(elapsed)) return false;
    const relativeMs = Math.max(this.#entries.at(-1)?.relativeMs ?? 0, elapsed);
    this.#entries.push(
      Object.freeze({ seq, relativeMs, attempt: attempt ?? seq, scope, source, code }),
    );
    return true;
  }

  groups(source = "") {
    const groups = new Map<string, HistoryEvent[]>();
    for (const entry of this.#entries) {
      const key = `${entry.scope}-${entry.attempt}`;
      const group = groups.get(key);
      if (group) group.push(entry);
      else groups.set(key, [entry]);
    }
    // Reverse attempts, never the events in a single attempt. The clock may tie or pause.
    return Array.from(groups.values())
      .reverse()
      .map((group) => (source ? group.filter((entry) => entry.source === source) : group))
      .filter((group) => group.length > 0);
  }

  clear() {
    this.#entries = [];
    this.#started = this.#clock();
  }
}
