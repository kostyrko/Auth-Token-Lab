import { remainingText } from "../../domain/token-alerts";
import type { inspectTime, TokenFacts } from "../../domain/token-summary";
import { utc } from "./token-claims";
import { el } from "./ui";

export function tokenClock(card: HTMLElement, id: string, facts: TokenFacts) {
  const area = el("div", "", "token-clock");
  const line = el("div", "", "row");
  const status = el("strong");
  const remaining = el("span");
  const warning = el("span", "Expiring soon", "warning");
  const progress = el("progress");
  progress.setAttribute("aria-label", `Remaining lifetime of session ${id}`);
  line.append(status, remaining, warning);
  area.append(line, progress);
  if (facts.dates.exp !== undefined)
    area.append(el("small", `Expires ${utc(facts.dates.exp)}`, "muted"));
  if (facts.parseStatus === "UNVERIFIED" || facts.parseStatus === "FIXTURE") card.append(area);
  return (result: ReturnType<typeof inspectTime>, warn: boolean) => {
    status.textContent = result.status;
    status.className =
      result.status === "IN_WINDOW" ? "good" : result.status === "EXPIRED" ? "danger" : "muted";
    remaining.textContent = result.status === "EXPIRED" ? "" : remainingText(result.remaining);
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
