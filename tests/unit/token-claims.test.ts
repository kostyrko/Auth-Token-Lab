import { describe, expect, it } from "vitest";
import { TestSessions } from "../../src/application/test-sessions";
import { describeToken, inspectTime } from "../../src/domain/token-summary";

function fixture(claims: unknown) {
  return `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.test`;
}

describe("unverified time projection", () => {
  it("only keeps the three numeric dates, including zeros", () => {
    const source = fixture({
      iat: 0,
      nbf: 0,
      exp: 60.5,
      aud: "same audience",
      sub: "<img src=x>",
      custom: { name: "é" },
    });
    expect(describeToken(source)).toEqual({
      kind: "JWT",
      parseStatus: "UNVERIFIED",
      dates: { iat: 0, nbf: 0, exp: 60.5 },
    });
    const sessions = new TestSessions();
    sessions.create(source, ["web"]);
    sessions.create(source, ["management"]);
    const copy = sessions.describe("A");
    copy.dates.exp = 0;
    expect(sessions.describe("A").dates.exp).toBe(60.5);
    expect(sessions.list().map((item) => item.id)).toEqual(["A", "B"]);
  });
  it("separates opaque input, unsupported encryption, missing dates and damaged payloads", () => {
    expect(describeToken("TEST_A").kind).toBe("Opaque");
    expect(describeToken("a.b.c.d.e").kind).toBe("JWE");
    expect(describeToken(fixture({}))).toEqual({
      kind: "JWT",
      parseStatus: "UNVERIFIED",
      dates: {},
    });
    for (const input of [
      "a.!.c",
      "a._w.c",
      "a.e30=.c",
      "a..c",
      "a.A.c",
      fixture(null),
      fixture([]),
      fixture("bad"),
      fixture({ sub: "A".repeat(12 * 1024) }),
    ]) {
      expect(describeToken(input).parseStatus).toBe("BAD_PAYLOAD");
      expect(inspectTime(describeToken(input), 1).status).toBe("INVALID_INPUT");
    }
  });
  it("rejects wrong types, unsupported precision, millisecond timestamps and inverted windows", () => {
    for (const bad of ["60", true, null, {}, []]) {
      expect(describeToken(fixture({ exp: bad })).parseStatus).toBe("BAD_TYPE");
    }
    for (const bad of [-1, 0.0001, 253402300800, 1_700_000_000_000]) {
      expect(describeToken(fixture({ iat: bad })).parseStatus).toBe("UNSUPPORTED_TIME");
    }
    for (const invalid of [
      { nbf: 60, exp: 60 },
      { iat: 61, exp: 60 },
    ]) {
      expect(describeToken(fixture(invalid)).parseStatus).toBe("INVALID_WINDOW");
    }
    const fractional = describeToken(fixture({ exp: 60.5 }));
    expect(inspectTime(fractional, 60.499).status).toBe("IN_WINDOW");
    expect(inspectTime(fractional, 60.5).status).toBe("EXPIRED");
  });
  it("separates remaining time, declared lifetime and the independent criterion", () => {
    const a = describeToken(fixture({ iat: 0, exp: 2700 }));
    const b = describeToken(fixture({ iat: 900, exp: 2700 }));
    const partial = describeToken(fixture({ exp: 2700 }));
    expect(inspectTime(a, 1500, 1800)).toMatchObject({
      remaining: 1200,
      declaredTtl: 2700,
      delta: 900,
      match: "MISMATCH",
    });
    expect(inspectTime(b, 1500, 1800)).toMatchObject({
      remaining: 1200,
      declaredTtl: 1800,
      delta: 0,
      match: "MATCH",
    });
    expect(inspectTime(a, 1500)).toMatchObject({ delta: null, match: null });
    expect(inspectTime(partial, 1500, 1800)).toMatchObject({
      remaining: 1200,
      declaredTtl: null,
      delta: null,
      match: null,
    });
  });
});
