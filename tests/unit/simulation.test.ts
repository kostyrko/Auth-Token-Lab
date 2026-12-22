import { describe, expect, it } from "vitest";
import { fixtureExpectation, relativeClock } from "../../src/domain/simulation";

describe("synthetic clocks", () => {
  it("copies offsets and preserves all source dates", () => {
    const input = Object.freeze({ iat: 100.001, nbf: 105.001, exp: 160.001 });
    expect(relativeClock(input, 112)).toEqual({
      ok: true,
      start: 100.001,
      basis: "iat",
      input: { atSec: 0, nbfSec: 5, expSec: 60 },
    });
  });
  it("chooses an earlier boundary when iat would hide the start", () => {
    expect(relativeClock({ iat: 30, nbf: 10, exp: 60 }, 40)).toMatchObject({
      basis: "earliest boundary",
      input: { atSec: 0, nbfSec: 0, expSec: 50 },
    });
    expect(relativeClock({ exp: 60 }, 40)).toMatchObject({
      basis: "entry time",
      input: { nbfSec: null, expSec: 20 },
    });
    expect(relativeClock({ nbf: 5 }, 40)).toMatchObject({ input: { nbfSec: 0, expSec: null } });
  });
  it("asks for another preset instead of truncating dates", () => {
    expect(relativeClock({ iat: 100 }, 200)).toEqual({ ok: false, reason: "NO_BOUNDARIES" });
    expect(relativeClock({ nbf: 10, exp: 10 }, 1)).toEqual({ ok: false, reason: "INVALID_WINDOW" });
    expect(relativeClock({ iat: 0, exp: 604800.001 }, 1)).toEqual({
      ok: false,
      reason: "OUT_OF_RANGE",
    });
    expect(relativeClock({ iat: 0, exp: 604800 }, 1).ok).toBe(true);
  });
  it("never uses a result as its own oracle", () => {
    expect(fixtureExpectation({ atSec: 59, nbfSec: 5, expSec: 60 })).toBe("IN_WINDOW");
    expect(fixtureExpectation({ atSec: 60, nbfSec: 5, expSec: 60 })).toBe("EXPIRED");
    expect(fixtureExpectation({ atSec: 59, nbfSec: 5, expSec: null })).toBeNull();
    expect(fixtureExpectation({ atSec: 32, nbfSec: 5, expSec: 60 })).toBeNull();
  });
});
