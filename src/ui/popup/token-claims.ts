import { inspectTime, type TokenFacts } from "../../domain/token-summary";
import { el } from "./ui";

const messages: Record<TokenFacts["parseStatus"], string> = {
  UNVERIFIED: "JWT · Unverified",
  UNSUPPORTED: "Unsupported JWE",
  OPAQUE: "Opaque · Expiry unknown",
  BAD_PAYLOAD: "Malformed token",
  BAD_TYPE: "Invalid time field",
  UNSUPPORTED_TIME: "Unsupported time",
  INVALID_WINDOW: "Invalid time window",
  FIXTURE: "Demo · Synthetic times",
};

export function description(facts: TokenFacts) {
  return el("span", messages[facts.parseStatus], "small muted");
}

export function utc(seconds: number | undefined) {
  if (seconds === undefined) return "Not declared";
  return new Date(Math.round(seconds * 1000))
    .toISOString()
    .replace("T", " ")
    .replace(/(?:\.000)?Z$/, " UTC");
}

/** The tester's own time zone, named so it is never mistaken for UTC. */
export function localTime(seconds: number) {
  return new Date(Math.round(seconds * 1000)).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "long",
  });
}

function duration(seconds: number | null) {
  if (seconds === null) return "Unknown";
  if (seconds > 0 && seconds % 60 === 0) return `${seconds / 60} min (${seconds} s)`;
  return `${seconds} s`;
}

export function timeClaims(facts: TokenFacts) {
  const fields = el("dl", "", "claim-list");
  for (const [name, seconds] of [
    ["Issued at (iat)", facts.dates.iat],
    ["Usable from (nbf)", facts.dates.nbf],
    ["Expires at (exp)", facts.dates.exp],
  ] as const)
    fields.append(el("dt", name), el("dd", utc(seconds)));
  return fields;
}

export function appendClaims(card: HTMLElement, facts: TokenFacts, expectedTtl: number | null) {
  if (facts.parseStatus !== "UNVERIFIED" && facts.parseStatus !== "FIXTURE") return;
  const details = el("details");
  const fields = timeClaims(facts);
  const add = (name: string, text: string, cls = "") =>
    fields.append(el("dt", name), el("dd", text, cls));
  const result = inspectTime(facts, Date.now() / 1000, expectedTtl);
  add("Declared TTL", duration(result.declaredTtl));
  add("Expected TTL", expectedTtl === null ? "Not set" : duration(expectedTtl));
  if (result.delta !== null && result.match) {
    const sign = result.delta > 0 ? "+" : "";
    add(
      "Difference",
      `${sign}${result.delta} s · ${result.match}`,
      result.match === "MATCH" ? "good" : "warning",
    );
  }
  details.append(
    el("summary", "Issued, usable and expiry times"),
    fields,
    el(
      "p",
      "TTL is the time between issue and expiry. The countdown shows how much of that time remains.",
      "muted small",
    ),
    el("p", "Server response not observed", "muted small"),
  );
  card.append(details);
}
