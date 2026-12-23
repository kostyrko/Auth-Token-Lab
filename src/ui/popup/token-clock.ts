import { alertActive } from "../../domain/time";
import { remainingText } from "../../domain/token-alerts";
import { inspectTime, type TokenFacts } from "../../domain/token-summary";
import { localTime, utc } from "./token-claims";
import { el, type UI } from "./ui";

// Four different situations a tester can meet. Each needs a different next step.
const outcomes = {
  IN_WINDOW: {
    label: "Within the token’s time window",
    help: "The dates allow use now. Only the server can confirm access.",
    cls: "good",
  },
  NOT_YET: {
    label: "Not valid yet",
    help: "The start time (nbf) is in the future. Check that the computer and server clocks agree.",
    cls: "warning",
  },
  EXPIRED: {
    label: "Expired",
    help: "The expiry time (exp) has passed. The server should refuse this token.",
    cls: "danger",
  },
  UNKNOWN: {
    label: "No expiry time",
    help: "The token has no exp field, so this tool can’t tell when it stops working.",
    cls: "warning",
  },
  INVALID_INPUT: {
    label: "Invalid time fields",
    help: "A date in the token can’t be used, so there is no countdown.",
    cls: "danger",
  },
};
export type ClockStatus = keyof typeof outcomes;
export const clockLabel = (status: ClockStatus) => outcomes[status];
// An inspected token has its own countdown but never generates assignment events.
export function inspectionClock(
  card: HTMLElement,
  facts: TokenFacts,
  ui: UI,
  id: string | null = null,
) {
  const paint = tokenClock(card, id, facts);
  const tick = () => {
    const time = inspectTime(facts, Date.now() / 1000);
    paint(time, alertActive(time.remaining, Math.max(ui.alertLead, ui.finalLead ?? 0)));
  };
  tick();
  return tick;
}

export function tokenClock(card: HTMLElement, id: string | null, facts: TokenFacts) {
  const area = el("div", "", "token-clock");
  const line = el("div", "", "row");
  const status = el("strong");
  const remaining = el("strong", "", "countdown");
  const help = el("p", "", "small muted");
  const warning = el("span", "Expiring soon", "warning");
  const progress = el("progress");
  progress.setAttribute(
    "aria-label",
    id ? `Remaining lifetime of session ${id}` : "Remaining lifetime of inspected token",
  );
  line.append(status, remaining, warning);
  area.append(line, progress, help);
  if (facts.dates.exp !== undefined)
    area.append(
      el("small", `Expires ${utc(facts.dates.exp)}`, "muted"),
      el("small", `In your time zone: ${localTime(facts.dates.exp)}`, "muted local-time"),
    );
  if (facts.parseStatus === "UNVERIFIED" || facts.parseStatus === "FIXTURE") card.append(area);
  return (result: ReturnType<typeof inspectTime>, warn: boolean) => {
    const { label, help: text, cls } = outcomes[result.status];
    status.textContent = label;
    status.className = cls;
    // Repeating identical text would interrupt a screen reader every second.
    if (help.textContent !== text) help.textContent = text;
    remaining.textContent = result.status === "EXPIRED" ? "" : remainingText(result.remaining);
    remaining.className = warn ? "countdown warning" : "countdown";
    warning.hidden = !warn;
    const { remaining: left, declaredTtl: ttl } = result;
    if (left !== null && ttl !== null && ttl > 0 && left <= ttl) {
      progress.max = ttl;
      progress.value = left;
      progress.hidden = false;
      progress.className = warn ? "warning" : "";
    } else progress.hidden = true;
  };
}
