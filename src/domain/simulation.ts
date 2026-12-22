import type { TimeInput } from "../contracts/report";
import { evaluateTime, type TimeClaims, type TimeStatus } from "./time";

export const maxOffset = 604800;

// These are explicit fixture expectations, independent from the product calculation.
const fixture = new Map<number, TimeStatus>([
  [0, "NOT_YET"],
  [4, "NOT_YET"],
  [5, "IN_WINDOW"],
  [6, "IN_WINDOW"],
  [59, "IN_WINDOW"],
  [60, "EXPIRED"],
  [61, "EXPIRED"],
]);

export function fixtureExpectation(input: TimeInput) {
  if (input.nbfSec !== 5 || input.expSec !== 60) return null;
  return fixture.get(input.atSec) ?? null;
}

type RelativeClock =
  | {
      ok: true;
      basis: "iat" | "earliest boundary" | "entry time";
      start: number;
      input: TimeInput;
    }
  | { ok: false; reason: "NO_BOUNDARIES" | "INVALID_WINDOW" | "OUT_OF_RANGE" };

export function relativeClock(dates: TimeClaims, nowSec: number): RelativeClock {
  if (evaluateTime(nowSec, dates).error) return { ok: false, reason: "INVALID_WINDOW" };
  const { iat, nbf, exp } = dates;
  if (nbf === undefined && exp === undefined) return { ok: false, reason: "NO_BOUNDARIES" };
  const first = Math.min(nowSec, nbf ?? nowSec, exp ?? nowSec);
  const fromIat = iat !== undefined && (nbf === undefined || iat <= nbf);
  const start = fromIat ? iat : first;
  const sinceStart = (time: number) => (Math.round(time * 1000) - Math.round(start * 1000)) / 1000;
  const nbfSec = nbf === undefined ? null : sinceStart(nbf);
  const expSec = exp === undefined ? null : sinceStart(exp);
  if ((nbfSec !== null && nbfSec > maxOffset) || (expSec !== null && expSec > maxOffset))
    return { ok: false, reason: "OUT_OF_RANGE" };
  return {
    ok: true,
    start,
    basis: fromIat ? "iat" : start === nowSec ? "entry time" : "earliest boundary",
    input: { atSec: 0, nbfSec, expSec },
  };
}
