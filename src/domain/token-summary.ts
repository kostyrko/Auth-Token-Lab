import { evaluateTime, isTime, type TimeClaims } from "./time";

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

// Decode the payload locally without verifying a signature or interpreting any other claims.
export function describeToken(raw: string): TokenFacts {
  if (raw.length > tokenLimit || new TextEncoder().encode(raw).length > tokenLimit)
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

  try {
    const binary = atob(payload.replaceAll("-", "+").replaceAll("_", "/"));
    if (binary.length > payloadLimit) return malformed();
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const claims: unknown = JSON.parse(text);
    if (!claims || typeof claims !== "object" || Array.isArray(claims)) return malformed();

    const dates: TimeClaims = {};
    for (const key of ["iat", "nbf", "exp"] as const) {
      if (!Object.hasOwn(claims, key)) continue;
      const value = (claims as Record<string, unknown>)[key];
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
  } catch {
    return malformed();
  }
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
