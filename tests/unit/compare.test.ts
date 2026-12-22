import { describe, expect, it } from "vitest";
import { compare, evaluateRefresh, snapshot } from "../../src/domain/compare";

function fixture() {
  return {
    epoch: "first",
    cookiePresent: true,
    cookieExpiry: 1200,
    services: [
      { id: "web", name: "Web", source: "Demo" },
      { id: "management", name: "Management", source: "Demo" },
    ],
    summaries: [
      {
        id: "A",
        kind: "Demo",
        services: ["web", "management"],
        ttl: 1800,
        exp: 1800,
        status: "IN_WINDOW",
        secret: "synthetic-marker",
      },
    ],
  };
}

describe("Compare snapshots", () => {
  it("copies metadata only and ignores local alias edits", () => {
    const source = fixture();
    const before = snapshot(source, true, 1, 100);
    source.services[0] = { id: "web", name: "Unrelated text", source: "Demo" };
    const after = snapshot(source, true, 2, 200);
    expect(JSON.stringify(before)).not.toContain("synthetic-marker");
    expect(JSON.stringify(after)).not.toContain("Unrelated text");
    expect(compare(before, after)?.services.map((row) => row.changed)).toEqual([[], []]);
    expect(snapshot(source, false, 1, 300).cookie).toBeNull();
  });
  it("distinguishes missing evidence, status changes, assignments and cookie changes", () => {
    const source = fixture();
    const before = snapshot(source, true, 1, 100);
    source.cookieExpiry = 1000;
    source.summaries[0] = {
      id: "A",
      kind: "Demo",
      status: "EXPIRED",
      exp: 1800,
      ttl: 1800,
      services: ["web"],
      secret: "",
    };
    source.summaries.push({
      id: "B",
      kind: "Demo",
      status: "EXPIRED",
      exp: 3000,
      ttl: 2700,
      services: ["management"],
      secret: "",
    });
    const after = snapshot(source, true, 2, 100);
    expect(compare(before, after)?.cookieChanged).toBe(true);
    expect(compare(before, after)?.services.map((row) => row.changed)).toEqual([
      ["status"],
      ["assignment", "expiry", "ttl", "status"],
    ]);
    source.services.pop();
    source.cookiePresent = false;
    const final = snapshot(source, true, 3, 200);
    expect(compare(after, final)?.services[1]?.to).toBeUndefined();
    expect(final.cookie).toEqual({ present: false, expiry: null });
  });
  it("refuses other epochs, modes and reversed snapshots", () => {
    const before = snapshot(fixture(), true, 1, 1);
    const after = snapshot(fixture(), true, 2, 2);
    expect(compare(before, { ...after, epoch: "other" })).toBeNull();
    expect(compare(before, { ...after, demo: false })).toBeNull();
    expect(compare(after, before)).toBeNull();
  });
});
describe("Controlled refresh", () => {
  it.each([
    ["Shared B", "B / B", "PASS", "MATCH"],
    ["Shared B", "B / A", "FAIL", "MATCH"],
    ["Shared B", "B / missing", "INCONCLUSIVE", "MATCH"],
    ["Independent", "B / C", "PASS", "MATCH"],
    ["Independent", "B / C · Web TTL 45 min", "PASS", "MISMATCH"],
  ] as const)("%s after %s", (policy, sample, assignment, webTtl) => {
    const result = evaluateRefresh(policy, sample, true);
    expect(result.assignment).toBe(assignment);
    expect(result.webTtl).toBe(webTtl);
    expect(result.managementTtl).toBe(sample === "B / missing" ? "INCONCLUSIVE" : "MATCH");
    expect(result.http).toBe("NOT_OBSERVED");
  });
  it("requires a policy and a completed grace period", () => {
    expect(evaluateRefresh("None", "B / B", true).assignment).toBe("UNASSESSED");
    expect(evaluateRefresh("Shared B", "B / B", false).assignment).toBe("INCONCLUSIVE");
    expect(evaluateRefresh("Shared B", "B / A", true).management).toBe("FAIL");
  });
});
