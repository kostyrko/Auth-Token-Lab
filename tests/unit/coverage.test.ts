import { describe, expect, it } from "vitest";
import { describeToken, inspectTime } from "../../src/domain/token-summary";

describe("QA-10 · Missing claims at T+59", () => {
  it.each([
    [{ iat: 0, nbf: 5 }, "UNKNOWN", null, null],
    [{ nbf: 5, exp: 60 }, "IN_WINDOW", 1, null],
    [{ iat: 0, exp: 60 }, "IN_WINDOW", 1, 60],
    [{ exp: 60 }, "IN_WINDOW", 1, null],
    [{ nbf: 60 }, "NOT_YET", null, null],
  ] as const)("keeps missing values absent for %j", (claims, status, remaining, declaredTtl) => {
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const facts = describeToken(`e30.${payload}.TEST`);
    expect(facts.dates).toEqual(claims);
    expect(inspectTime(facts, 59)).toMatchObject({ status, remaining, declaredTtl });
  });
});
