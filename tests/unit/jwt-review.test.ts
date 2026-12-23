import { describe, expect, it } from "vitest";
import { listClaims, timeIssues } from "../../src/domain/claim-guide";
import { overall, scenarios } from "../../src/domain/site-scenarios";
import { ExpiryAlerts } from "../../src/domain/token-alerts";
import { diffTokens } from "../../src/domain/token-diff";

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (claims: object) => `${part({ alg: "none", typ: "JWT" })}.${part(claims)}.x`;
const now = 1_800_000_000;

describe("claims in plain language", () => {
  it("explains standard claims and hides values that can identify a person", () => {
    const rows = listClaims(
      jwt({ sub: "PRIVATE_USER", email: "PRIVATE_MAIL", exp: now - 5, tenant: "PRIVATE_X" }),
      now,
    );
    expect(rows?.find((row) => row.name === "exp")).toMatchObject({
      group: "Time",
      state: "expired",
      seconds: now - 5,
    });
    expect(rows?.find((row) => row.name === "email")?.group).toBe("Personal");
    expect(rows?.find((row) => row.name === "tenant")?.group).toBe("Custom");
    expect(JSON.stringify(rows)).not.toContain("PRIVATE_");
    expect(rows?.every((row) => row.title && row.meaning)).toBe(true);
    expect(listClaims("TEST_OPAQUE", now)).toBeNull();
  });

  it.each([
    [{ iat: now, exp: now + 60 }, []],
    [{ iat: now }, ["exp"]],
    [{ iat: now, exp: (now + 60) * 1000 }, ["exp"]],
    [{ iat: now, exp: "soon" }, ["exp"]],
    [{ iat: now, nbf: now + 90, exp: now + 60 }, ["nbf"]],
  ])("reports time problems in %j", (claims, fields) => {
    const problems = timeIssues(jwt(claims)).filter((issue) => issue.level === "problem");
    expect(problems.map((issue) => issue.field)).toEqual(fields);
  });
});

describe("JWT comparison", () => {
  it("shows changed permissions, roles, audiences and times but only names other claims", () => {
    const diff = diffTokens(
      jwt({ aud: "web", roles: ["viewer"], scope: "read write", exp: now, sub: "PRIVATE_A" }),
      jwt({
        aud: ["web", "reports"],
        roles: ["admin"],
        scope: "read",
        exp: now + 60,
        sub: "PRIVATE_B",
      }),
    );
    const lists = Object.fromEntries(
      (diff?.lists ?? []).map(({ label, added, removed }) => [label, [added, removed]]),
    );
    expect(lists).toMatchObject({
      "Audience (aud)": [["reports"], []],
      Roles: [["admin"], ["viewer"]],
      Scopes: [[], ["write"]],
    });
    expect(diff?.times).toEqual([{ field: "exp", before: now, after: now + 60, delta: 60 }]);
    expect(diff?.hidden).toEqual([{ name: "sub", change: "changed" }]);
    expect(JSON.stringify(diff)).not.toContain("PRIVATE_");
  });

  it("recognizes equal claims and refuses opaque values", () => {
    const token = jwt({ aud: "web", exp: now });
    expect(diffTokens(token, token)?.identical).toBe(true);
    expect(diffTokens(token, "TEST_OPAQUE")).toBeNull();
  });
});

describe("expiry warnings", () => {
  it("warns once per threshold and only once when both are crossed together", () => {
    const alerts = new ExpiryAlerts();
    const crossed = (left: number) => alerts.update("A", left, 300, 60).crossed;
    expect([301, 300, 299, 61, 60, 59, 1].map(crossed)).toEqual([
      null,
      "early",
      null,
      null,
      "final",
      null,
      null,
    ]);
    alerts.clear();
    expect([400, 30, 20].map(crossed)).toEqual([null, "final", null]);
    alerts.clear();
    // A token that is already close to expiry is shown, not announced.
    expect(alerts.update("A", 30, 300, 60)).toEqual({ warning: true, crossed: null });
    alerts.clear();
    expect([400, 30, 20].map((left) => alerts.update("A", left, 0, 0).crossed)).toEqual([
      null,
      null,
      null,
    ]);
  });
});

describe("QA scenarios", () => {
  it("answers every question a tester needs before and after the check", () => {
    expect(scenarios).toHaveLength(8);
    for (const scenario of scenarios)
      for (const [key, value] of Object.entries(scenario))
        expect(value.length, `${scenario.name} · ${key}`).toBeGreaterThan(0);
  });

  it("needs both the screen and the server for PASS", () => {
    expect(overall("PASS", "PASS")).toBe("PASS");
    expect(overall("PASS", "INCONCLUSIVE")).toBe("INCONCLUSIVE");
    expect(overall("INCONCLUSIVE", "PASS")).toBe("INCONCLUSIVE");
    expect(overall("PASS", "FAIL")).toBe("FAIL");
    expect(overall("FAIL", "INCONCLUSIVE")).toBe("FAIL");
  });
});
