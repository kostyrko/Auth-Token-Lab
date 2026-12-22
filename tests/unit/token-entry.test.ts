import { describe, expect, it } from "vitest";
import { TestSessions } from "../../src/application/test-sessions";
import { EphemeralValues } from "../../src/platform/browser/ephemeral-values";

describe("manual test values", () => {
  it("accepts printable ASCII with at most one optional scheme", () => {
    for (const input of [
      "TEST_A",
      " Bearer TEST_A ",
      " bEaReR    TEST_A  ",
      "Bearerish",
      "_-=.!",
      "A".repeat(16384),
    ]) {
      expect(new EphemeralValues().put(input)).toEqual({ id: "A" });
    }
  });

  it("enforces a byte limit before removal of spaces and scheme", () => {
    const store = new EphemeralValues();
    expect(store.put(`Bearer ${"X".repeat(16377)}`)).toEqual({ id: "A" });
    for (const input of [
      ` ${"A".repeat(16384)}`,
      `Bearer ${"X".repeat(16378)}`,
      "é".repeat(8193),
    ]) {
      expect(store.put(input)).toEqual({ error: "TOKEN_TOO_LONG" });
    }
  });

  it("rejects ambiguous, empty, whitespace-containing and control inputs with fixed codes", () => {
    const store = new EphemeralValues();
    for (const input of ["", " ", "Bearer ", "bEARER"]) {
      expect(store.put(input)).toEqual({ error: "EMPTY_TOKEN" });
    }
    for (const input of ["Bearer Bearer TEST_A", "bearer  BeArEr"]) {
      expect(store.put(input)).toEqual({ error: "MULTIPLE_PREFIXES" });
    }
    for (const input of ["A B", "TEST_A\r", "\nTEST_A", "A\tB", "A\x00", "A\x7f", "\u00a0TEST_A"]) {
      expect(store.put(input)).toEqual({ error: "INVALID_CHARACTERS" });
    }
  });

  it("keeps the input out of session metadata, validation results and serialization", () => {
    const sessions = new TestSessions();
    const marker = "SYNTHETIC_ENTRY";
    const saved = sessions.create(marker, ["web", "web"]);
    const rejected = sessions.create(`${marker}\n`, ["reports"]);
    expect(saved).toEqual({ id: "A" });
    expect(rejected).toEqual({ error: "INVALID_CHARACTERS" });
    expect(sessions.list()).toEqual([{ id: "A", source: "Manual", services: ["web"] }]);
    expect(
      JSON.stringify({ sessions, saved, rejected, rows: sessions.list() }).includes(marker),
    ).toBe(false);
    expect(sessions.create(marker, [])).toEqual({ error: "SELECT_SERVICE" });
    sessions.clear();
    expect(sessions.list()).toEqual([]);
  });
});
