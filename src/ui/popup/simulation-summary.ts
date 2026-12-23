import type { Outcome, Report } from "../../contracts/report";

export const outcomeLabels: Record<Outcome, string> = {
  NOT_YET: "Too early to use",
  IN_WINDOW: "Within the token’s time window",
  EXPIRED: "Expired",
  UNKNOWN: "Expiry unknown",
  UNAUTHORIZED: "Unauthorized (401)",
  FORBIDDEN_UNKNOWN: "Forbidden (403), cause unknown",
  INSUFFICIENT_SCOPE: "Insufficient permission (403)",
  REFRESHED: "Refresh succeeds",
  SIGN_IN_REQUIRED: "Sign-in required",
  TIMEOUT: "Refresh times out",
};

const httpResults = {
  DENIED_401: "Request denied (401). The cause is unknown.",
  DENIED_403: "Request forbidden (403). The cause is unknown.",
  DENIED_SCOPE: "Request forbidden (403). The token lacks the required scope.",
  REFRESH_OK: "Refresh and retry succeeded after a 401.",
  REFRESH_DENIED: "Refresh denied after a 401. Sign-in required.",
  REFRESH_TIMEOUT: "Refresh timed out after a 401. No retry.",
};

function instant(seconds: number) {
  if (seconds > 60 && seconds % 60 === 0) return `${seconds / 60} minutes`;
  return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
}

// Only report codes and the relative test instant belong in these summaries.
export function simulationSummary({ scenario, outcome, verdict }: Report) {
  const result =
    scenario.kind === "HTTP"
      ? httpResults[scenario.input.preset]
      : `${outcomeLabels[outcome]} at ${instant(scenario.input.atSec)}.`;
  const expected = scenario.expected;
  const comparison =
    expected === null
      ? "No expected result was set."
      : verdict === "PASS"
        ? scenario.expectedSource === "FIXTURE"
          ? "This matches the example."
          : "This matches your expectation."
        : `Expected “${outcomeLabels[expected]}” instead.`;
  return `${result} ${comparison} No server was contacted.`;
}
