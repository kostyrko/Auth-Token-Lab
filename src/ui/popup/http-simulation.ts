import type { Outcome, Preset, Report } from "../../contracts/report";
import { el } from "./ui";

// User-facing examples are defined independently of the event evaluator.
export const httpPresets = {
  DENIED_401: {
    name: "401 · Unauthorized",
    expected: "UNAUTHORIZED",
    description: "A 401 response leaves the cause unknown. Expiration is unconfirmed.",
  },
  DENIED_403: {
    name: "403 · Unknown cause",
    expected: "FORBIDDEN_UNKNOWN",
    description: "A 403 alone leaves the cause unknown. No refresh is scheduled.",
  },
  DENIED_SCOPE: {
    name: "403 · Insufficient scope",
    expected: "INSUFFICIENT_SCOPE",
    description: "This example includes an explicit insufficient_scope signal.",
  },
  REFRESH_OK: {
    name: "Refresh succeeds",
    expected: "REFRESHED",
    description: "Refresh once after a 401 and retry the original request once.",
  },
  REFRESH_DENIED: {
    name: "Refresh denied",
    expected: "SIGN_IN_REQUIRED",
    description: "A second 401 ends the sequence. Sign-in is required.",
  },
  REFRESH_TIMEOUT: {
    name: "Refresh timeout",
    expected: "TIMEOUT",
    description: "The refresh deadline passes without an HTTP response. No retry follows.",
  },
} satisfies Record<Preset, { name: string; expected: Outcome; description: string }>;

const labels = {
  HTTP_401: "Request · 401",
  HTTP_403: "Request · 403",
  INSUFFICIENT_SCOPE: "Signal · insufficient_scope",
  REFRESH_200: "Refresh · 200",
  RETRY_200: "Retry · 200",
  REFRESH_401: "Refresh · 401",
  REFRESH_TIMEOUT: "Refresh · Timeout",
} as const;

export function renderHttpEvents(events: Report["events"]) {
  const list = el("ol", "", "stack");
  list.setAttribute("aria-label", "Simulated HTTP events");
  for (const event of events) {
    if (event !== "TIME_EVALUATED") list.append(el("li", labels[event]));
  }
  return list;
}
