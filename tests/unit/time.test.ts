import { describe, expect, it } from "vitest";
import { alertActive, evaluateTime, isTime, type TimeClaims } from "../../src/domain/time";

describe("time window in seconds", () => {
  it.each([
    [0, "NOT_YET", 60],
    [4, "NOT_YET", 56],
    [5, "IN_WINDOW", 55],
    [59, "IN_WINDOW", 1],
    [60, "EXPIRED", 0],
    [61, "EXPIRED", 0],
  ] as const)("classifies T+%s", (now, status, remaining) => {
    expect(evaluateTime(now, { nbf: 5, exp: 60 })).toMatchObject({ status, remaining });
  });

  it("keeps millisecond boundaries exact", () => {
    expect(evaluateTime(60.499, { exp: 60.5 })).toMatchObject({
      status: "IN_WINDOW",
      remaining: 0.001,
    });
    expect(evaluateTime(60.5, { exp: 60.5 }).status).toBe("EXPIRED");
    expect(evaluateTime(1.001, { iat: 1.001, exp: 1.003 }, 0.002)).toMatchObject({
      declaredTtl: 0.002,
      delta: 0,
      match: "MATCH",
    });
    expect(isTime(253402300799)).toBe(true);
  });

  it("distinguishes missing claims from zero and never uses iat as nbf", () => {
    expect(evaluateTime(59, { nbf: 5 })).toMatchObject({
      status: "UNKNOWN",
      remaining: null,
      declaredTtl: null,
    });
    expect(evaluateTime(4, { nbf: 5 }).status).toBe("NOT_YET");
    expect(evaluateTime(0, { exp: 0 }).status).toBe("EXPIRED");
    expect(evaluateTime(0, { iat: 15, exp: 60 }).status).toBe("IN_WINDOW");
    expect(evaluateTime(59, { exp: 60 }, 60)).toMatchObject({
      remaining: 1,
      declaredTtl: null,
      delta: null,
      match: null,
    });
    expect(evaluateTime(1, {}).status).toBe("UNKNOWN");
  });

  it.each([
    [{ exp: "60" }, "BAD_TYPE"],
    [{ nbf: null }, "BAD_TYPE"],
    [{ exp: Number.NaN }, "UNSUPPORTED_TIME"],
    [{ iat: Infinity }, "UNSUPPORTED_TIME"],
    [{ exp: 253402300800 }, "UNSUPPORTED_TIME"],
    [{ nbf: -1 }, "UNSUPPORTED_TIME"],
    [{ exp: 0.0001 }, "UNSUPPORTED_TIME"],
    [{ exp: 60, nbf: 60 }, "INVALID_WINDOW"],
    [{ exp: 59, nbf: 60 }, "INVALID_WINDOW"],
    [{ exp: 60, iat: 61 }, "INVALID_WINDOW"],
  ] as const)("rejects an invalid input", (claims, error) => {
    expect(evaluateTime(0, claims as TimeClaims)).toMatchObject({
      status: "INVALID_INPUT",
      error,
      remaining: null,
      match: null,
    });
  });

  it("keeps remaining time separate from declared and expected lifetime", () => {
    expect(evaluateTime(1500, { iat: 0, exp: 2700 }, 1800)).toMatchObject({
      remaining: 1200,
      declaredTtl: 2700,
      delta: 900,
      match: "MISMATCH",
    });
    expect(evaluateTime(1500, { iat: 900, exp: 2700 }, 1800)).toMatchObject({
      remaining: 1200,
      declaredTtl: 1800,
      delta: 0,
      match: "MATCH",
    });
    expect(evaluateTime(1500, { iat: 900, exp: 2700 })).toMatchObject({ delta: null, match: null });
    expect(evaluateTime(0, { iat: 0, exp: 0 }, 0)).toMatchObject({
      declaredTtl: 0,
      match: "MATCH",
    });
  });

  it.each([
    [null, false],
    [0, false],
    [0.001, true],
    [300, true],
    [300.001, false],
  ] as const)("evaluates an alert with %s seconds remaining", (remaining, expected) => {
    expect(alertActive(remaining)).toBe(expected);
    expect(alertActive(remaining, 0)).toBe(false);
  });
});
