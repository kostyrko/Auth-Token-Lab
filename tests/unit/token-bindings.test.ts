import { describe, expect, it } from "vitest";
import { TestSessions } from "../../src/application/test-sessions";

function fixture() {
  const sessions = new TestSessions();
  sessions.create("TEST_A", ["web", "management"]);
  sessions.create("TEST_B", ["reports"]);
  return sessions;
}

describe("explicit session bindings", () => {
  it("can split one shared binding and reuse an existing session without alias matching", () => {
    const sessions = fixture();
    expect(sessions.create("TEST_C", ["management"])).toEqual({ id: "C" });
    expect(sessions.list()).toEqual([
      { id: "A", source: "Manual", services: ["web"] },
      { id: "B", source: "Manual", services: ["reports"] },
      { id: "C", source: "Manual", services: ["management"] },
    ]);
    expect(sessions.assign("A", ["management"])).toEqual({ id: "A" });
    expect(sessions.assign("C", ["web"])).toEqual({ error: "UNKNOWN_SESSION" });
    expect(sessions.list()).toEqual(fixture().list());
  });

  it("keeps all previous bindings until the entire replacement is valid", () => {
    const sessions = fixture();
    expect(sessions.create("BAD INPUT", ["web", "management"])).toEqual({
      error: "INVALID_CHARACTERS",
    });
    expect(sessions.list()).toEqual(fixture().list());
    expect(sessions.create("TEST_C", ["web", "management"])).toEqual({ id: "C" });
    expect(sessions.list()).toEqual([
      { id: "B", source: "Manual", services: ["reports"] },
      { id: "C", source: "Manual", services: ["web", "management"] },
    ]);
    expect(sessions.assign("A", ["reports"])).toEqual({ error: "UNKNOWN_SESSION" });
  });

  it("only drops a shared record on its last detachment", () => {
    const sessions = fixture();
    sessions.prune(["management", "reports"]);
    expect(sessions.list()[0]?.services).toEqual(["management"]);
    sessions.list()[0]?.services.push("renamed");
    sessions.detach("A", ["management"]);
    expect(sessions.list()).toEqual([{ id: "B", source: "Manual", services: ["reports"] }]);
    expect(sessions.assign("A", ["reports"])).toEqual({ error: "UNKNOWN_SESSION" });
    expect(sessions.create("TEST_B", ["web"])).toEqual({ id: "C" });
  });
});
