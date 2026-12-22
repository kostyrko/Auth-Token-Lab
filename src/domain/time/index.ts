export type TimeClaims = { iat?: number; nbf?: number; exp?: number };
export type TimeStatus = "NOT_YET" | "UNKNOWN" | "EXPIRED" | "IN_WINDOW";
type TimeError = "BAD_TYPE" | "UNSUPPORTED_TIME" | "INVALID_WINDOW";

export type TimeResult = {
  status: TimeStatus | "INVALID_INPUT";
  error: TimeError | null;
  remaining: number | null;
  declaredTtl: number | null;
  delta: number | null;
  match: "MATCH" | "MISMATCH" | null;
};

const milliseconds = (seconds: number) => Math.round(seconds * 1000);

export function isTime(value: unknown): value is number {
  // A decimal such as 1.001 can produce an inexact product in binary.
  return (
    typeof value === "number" &&
    value >= 0 &&
    value <= 253402300799 &&
    milliseconds(value) / 1000 === value
  );
}

function invalid(error: TimeError): TimeResult {
  return {
    status: "INVALID_INPUT",
    error,
    remaining: null,
    declaredTtl: null,
    delta: null,
    match: null,
  };
}

export function alertActive(remaining: number | null, leadSec = 300) {
  return remaining !== null && remaining > 0 && remaining <= leadSec;
}

/** All inputs and outputs use seconds. Omit absent claims. No wall clock or server evidence. */
export function evaluateTime(
  nowSec: number,
  dates: TimeClaims,
  expectedTtl: number | null = null,
): TimeResult {
  const { iat, nbf, exp } = dates;
  const times = [nowSec, ...[iat, nbf, exp].filter((value) => value !== undefined)];
  if (expectedTtl !== null) times.push(expectedTtl);
  if (times.some((value) => typeof value !== "number")) return invalid("BAD_TYPE");
  if (!times.every(isTime)) return invalid("UNSUPPORTED_TIME");
  if (
    exp !== undefined &&
    ((nbf !== undefined && nbf >= exp) || (iat !== undefined && iat > exp))
  ) {
    return invalid("INVALID_WINDOW");
  }

  let status: TimeStatus;
  if (nbf !== undefined && nowSec < nbf) status = "NOT_YET";
  else if (exp === undefined) status = "UNKNOWN";
  else if (nowSec >= exp) status = "EXPIRED";
  else status = "IN_WINDOW";

  const endMs = exp === undefined ? null : milliseconds(exp);
  const remaining = endMs === null ? null : Math.max(0, endMs - milliseconds(nowSec)) / 1000;
  const ttlMs = endMs !== null && iat !== undefined ? endMs - milliseconds(iat) : null;
  const delta =
    ttlMs !== null && expectedTtl !== null ? (ttlMs - milliseconds(expectedTtl)) / 1000 : null;
  return {
    status,
    error: null,
    remaining,
    declaredTtl: ttlMs === null ? null : ttlMs / 1000,
    delta,
    match: delta === null ? null : delta === 0 ? "MATCH" : "MISMATCH",
  };
}
