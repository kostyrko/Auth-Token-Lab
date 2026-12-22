import { describe, expect, it } from "vitest";
import { TestSessions } from "../../src/application/test-sessions";
import { remainingText, TokenAlerts } from "../../src/domain/token-alerts";
import { inspectTime } from "../../src/domain/token-summary";

describe("session clock", () => {
  it("uses the current time on every read and keeps a missing end distinct", () => {
    const sessions = new TestSessions();
    sessions.seedDemo(1500);
    const a = sessions.describe("A");
    const b = sessions.describe("B");
    expect(inspectTime(a, 1500)).toMatchObject({ declaredTtl: 1800, remaining: 1104 });
    expect(inspectTime(b, 1500)).toMatchObject({ declaredTtl: 900, remaining: 204 });
    expect(inspectTime(a, 1704)).toMatchObject({ status: "IN_WINDOW", remaining: 900 });
    expect(inspectTime(b, 1704)).toMatchObject({ status: "EXPIRED", remaining: 0 });
    expect(inspectTime(b, 4000).remaining).toBe(0);
    expect(remainingText(null)).toBe("Expiry unknown");
    expect(remainingText(300.001)).toBe("5m 1s left");
    expect(remainingText(300)).toBe("5m 0s left");
    expect(remainingText(0.001)).toBe("<1 s left");
    expect(remainingText(0)).toBe("Expired");
  });

  it("emits only when the corresponding token crosses its threshold", () => {
    const alerts = new TokenAlerts();
    expect(alerts.update("A", 301, 300)).toEqual({ warning: false, crossed: false });
    expect(alerts.update("B", 204, 300)).toEqual({ warning: true, crossed: false });
    expect(alerts.update("A", 300, 300)).toEqual({ warning: true, crossed: true });
    expect(alerts.update("A", 299, 300)).toEqual({ warning: true, crossed: false });
    expect(alerts.update("A", 0, 300)).toEqual({ warning: false, crossed: false });
    expect(alerts.update("B", null, 300)).toEqual({ warning: false, crossed: false });
    expect(alerts.update("A", 100, 0)).toEqual({ warning: false, crossed: false });
    alerts.update("A", 500, 300);
    alerts.clear();
    expect(alerts.update("A", 200, 300).crossed).toBe(false);
  });

  it("temporarily suppresses timers for malformed Demo fixtures and restores their dates", () => {
    const sessions = new TestSessions();
    sessions.seedDemo(1500);
    const original = sessions.describe("A");
    sessions.updateDemo("A", "Malformed");
    expect(inspectTime(sessions.describe("A"), 1500)).toMatchObject({
      status: "INVALID_INPUT",
      remaining: null,
    });
    sessions.updateDemo("A", "Demo", 1500);
    expect(inspectTime(sessions.describe("A"), 1500).status).toBe("EXPIRED");
    sessions.updateDemo("A", original.kind, original.dates.exp);
    expect(sessions.describe("A")).toEqual(original);
  });

  it("cannot update manual dates through Demo changes", () => {
    const sessions = new TestSessions();
    sessions.create("TEST_A", ["web"]);
    sessions.updateDemo("A", "Demo", 60);
    expect(sessions.describe("A")).toEqual({ kind: "Opaque", parseStatus: "OPAQUE", dates: {} });
  });
});
