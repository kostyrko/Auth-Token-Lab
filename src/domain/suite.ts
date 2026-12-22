export const layers = {
  Client: "Observe the client with controlled time or responses.",
  API: "Requires an independent test server and controlled server state.",
  E2E: "Requires the full QA application path and a known starting state.",
} as const;
export type Layer = keyof typeof layers;

const clock = ["IN_WINDOW", "EXPIRED", "NOT_YET", "UNKNOWN"];
const time = (title: string, atSec: number, expected: string, expSec: number | null = 60) => ({
  title,
  input: { atSec, nbfSec: 5, expSec },
  action: `Evaluate at T+${atSec}s with nbf 5s and ${expSec === null ? "no exp" : "exp 60s"}.`,
  needs: "A clock controlled at the selected layer.",
  options: [expected, ...clock.filter((item) => item !== expected)],
});

function scenario(title: string, action: string, needs: string, ...options: string[]) {
  return { title, action, needs, options, input: null };
}

export const catalog = {
  beforeExpiry: time("Before expiration", 59, "IN_WINDOW"),
  atExpiry: time("At expiration", 60, "EXPIRED"),
  afterExpiry: time("After expiration", 61, "EXPIRED"),
  refreshOk: scenario(
    "Refresh succeeds",
    "401, refresh 200, retry 200 exactly once.",
    "Count refresh and retry operations.",
    "REFRESHED",
    "SIGN_IN_REQUIRED",
  ),
  refreshDenied: scenario(
    "Refresh fails",
    "401 followed by refresh 401. Stop retrying.",
    "Check sign-in and retry limits.",
    "SIGN_IN_REQUIRED",
    "REFRESHED",
  ),
  concurrent: scenario(
    "Concurrent requests",
    "Two simultaneous 401s. Check both retries.",
    "Confirm whether one refresh should serve both requests.",
    "ONE_REFRESH_TWO_RETRIES",
    "SEPARATE_REFRESHES",
  ),
  missingExpiry: time("No expiration claim", 59, "UNKNOWN", null),
  unauthorized: scenario(
    "401 Unauthorized",
    "Observe a 401 without a cause signal.",
    "Separate denial from token expiry.",
    "UNAUTHORIZED",
    "CAUSE_UNKNOWN",
  ),
  forbidden: scenario(
    "403 Forbidden",
    "Observe a 403 with or without a scope signal.",
    "Scope requires explicit evidence.",
    "FORBIDDEN_UNKNOWN",
    "INSUFFICIENT_SCOPE",
  ),
  timeout: scenario(
    "Refresh timeout",
    "Exceed the refresh deadline without an HTTP response.",
    "Control the deadline and observe cancellation.",
    "TIMEOUT",
    "SIGN_IN_REQUIRED",
  ),
  beforeStart: time("Before valid time", 4, "NOT_YET"),
  atStart: time("At valid time", 5, "IN_WINDOW"),
  separate: scenario(
    "Separate tokens",
    "Expire only the first of two sessions.",
    "Observe both service assignments independently.",
    "SECOND_UNCHANGED",
    "BOTH_EXPIRED",
  ),
  shared: scenario(
    "Shared token",
    "Refresh a shared session. Observe both services after the grace period.",
    "Require a replacement observation for each service.",
    "BOTH_REPLACED",
    "PARTIAL_REPLACEMENT",
  ),
  background: scenario(
    "Background tab",
    "Resume after the deadline.",
    "Control tab visibility and the clock on resume.",
    "RECOMPUTED",
    "SIGN_IN_REQUIRED",
  ),
  missingCookie: scenario(
    "Missing cookie",
    "Omit the synthetic session cookie.",
    "Specify the client's recovery policy.",
    "SIGN_IN_REQUIRED",
    "ANONYMOUS",
    "SESSION_RECOVERED",
  ),
};
export type CaseId = keyof typeof catalog;
export const caseIds = Object.keys(catalog) as CaseId[];
export type Selected = {
  id: CaseId;
  layer: Layer;
  expected: string | null;
  source: "FIXTURE" | "USER" | "NONE";
  confirmed: boolean;
};

export function createSuite() {
  const cases = new Map<CaseId, Readonly<Selected>>();
  let revision = 0;

  function select(id: CaseId, include: boolean) {
    if (cases.has(id) === include) return;
    const expected = catalog[id].options[0];
    if (include) {
      if (!expected) throw new Error("Missing criterion");
      cases.set(
        id,
        Object.freeze({ id, layer: "Client", expected, source: "FIXTURE", confirmed: false }),
      );
    } else cases.delete(id);
    revision++;
  }

  function edit(id: CaseId, layer: Layer, expected: string | null, source: Selected["source"]) {
    if (!cases.has(id) || !Object.hasOwn(layers, layer)) return;
    if (
      expected === null
        ? source !== "NONE"
        : !catalog[id].options.includes(expected) ||
          source === "NONE" ||
          (source === "FIXTURE" && catalog[id].options[0] !== expected)
    )
      return;
    cases.set(id, Object.freeze({ id, layer, expected, source, confirmed: false }));
    revision++;
  }

  function confirm(id: CaseId) {
    const item = cases.get(id);
    if (!item?.expected) return;
    cases.set(id, Object.freeze({ ...item, confirmed: !item.confirmed }));
    revision++;
  }

  return {
    select,
    edit,
    confirm,
    get revision() {
      return revision;
    },
    get selected() {
      return Array.from(cases.values());
    },
  };
}
