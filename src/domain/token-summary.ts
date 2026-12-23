import { type AccessClaims, projectAccess } from "./access-claims";
import { evaluateTime, isTime, type TimeClaims } from "./time";

export type { AccessClaims } from "./access-claims";

export const tokenLimit = 16 * 1024;
const payloadLimit = 12 * 1024;
export type TokenFacts = {
  kind: "JWT" | "Opaque" | "JWE" | "Malformed" | "Demo";
  parseStatus:
    | "UNVERIFIED"
    | "OPAQUE"
    | "UNSUPPORTED"
    | "BAD_PAYLOAD"
    | "BAD_TYPE"
    | "UNSUPPORTED_TIME"
    | "INVALID_WINDOW"
    | "FIXTURE";
  dates: TimeClaims;
};

function malformed(): TokenFacts {
  return { kind: "Malformed", parseStatus: "BAD_PAYLOAD", dates: {} };
}

type DecodedObject = { value: Record<string, unknown>; text: string };

function decodeObject(segment: string, limit: number): DecodedObject | null {
  if (segment.length > Math.ceil((limit * 4) / 3)) return null;
  try {
    const binary = atob(segment.replaceAll("-", "+").replaceAll("_", "/"));
    if (binary.length > limit) return null;
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    return { value: value as Record<string, unknown>, text };
  } catch {
    return null;
  }
}

// Keep decoded input private. The normal session path only projects numeric dates.
function readCandidate(raw: string): TokenFacts | { header: string; payload: DecodedObject } {
  if (
    typeof raw !== "string" ||
    raw.length > tokenLimit ||
    new TextEncoder().encode(raw).length > tokenLimit
  )
    return malformed();
  const segments = raw.split(".");
  if (segments.length === 5) return { kind: "JWE", parseStatus: "UNSUPPORTED", dates: {} };
  if (segments.length !== 3) return { kind: "Opaque", parseStatus: "OPAQUE", dates: {} };
  const [header, payload, signature] = segments;
  if (
    !header ||
    !payload ||
    signature === undefined ||
    !/^[A-Za-z0-9_-]+$/.test(header) ||
    !/^[A-Za-z0-9_-]+$/.test(payload) ||
    !/^[A-Za-z0-9_-]*$/.test(signature)
  )
    return malformed();

  const decoded = decodeObject(payload, payloadLimit);
  return decoded ? { header, payload: decoded } : malformed();
}

function readJwt(raw: string) {
  const candidate = readCandidate(raw);
  if ("kind" in candidate) return null;
  const header = decodeObject(candidate.header, 2048);
  if (!header || Object.hasOwn(header.value, "enc") || header.value.b64 === false) return null;
  return { header, payload: candidate.payload };
}

/** Only for an explicitly opened test-sample view. Drop this unverified projection on close. */
export function describeAccess(raw: string): AccessClaims | null {
  const jwt = readJwt(raw);
  return jwt ? projectAccess(jwt.header.value, jwt.payload.value) : null;
}

/** Decoded, unverified claims for on-demand explanations. Never store or log the result. */
export function readClaims(raw: string) {
  const jwt = readJwt(raw);
  return jwt ? { header: jwt.header.value, payload: jwt.payload.value } : null;
}

/** On-demand display only. Preserve the decoded JSON, including large integer literals. */
export function revealJwtJson(raw: string) {
  const jwt = readJwt(raw);
  return jwt ? { header: jwt.header.text, payload: jwt.payload.text } : null;
}

export function describeToken(raw: string): TokenFacts {
  const candidate = readCandidate(raw);
  if ("kind" in candidate) return candidate;
  const claims = candidate.payload.value;
  const dates: TimeClaims = {};
  for (const key of ["iat", "nbf", "exp"] as const) {
    if (!Object.hasOwn(claims, key)) continue;
    const value = claims[key];
    if (!isTime(value)) {
      return {
        kind: "JWT",
        parseStatus: typeof value === "number" ? "UNSUPPORTED_TIME" : "BAD_TYPE",
        dates: {},
      };
    }
    dates[key] = value;
  }
  const { error } = evaluateTime(0, dates);
  if (error) return { kind: "JWT", parseStatus: error, dates: {} };
  return { kind: "JWT", parseStatus: "UNVERIFIED", dates };
}

export function inspectTime(facts: TokenFacts, now: number, expectedTtl: number | null = null) {
  const result = evaluateTime(now, facts.dates, expectedTtl);
  if (
    ["BAD_PAYLOAD", "BAD_TYPE", "UNSUPPORTED_TIME", "INVALID_WINDOW"].includes(facts.parseStatus)
  ) {
    return {
      ...result,
      status: "INVALID_INPUT" as const,
      remaining: null,
      declaredTtl: null,
      delta: null,
      match: null,
    };
  }
  return result;
}
