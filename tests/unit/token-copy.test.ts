import { describe, expect, it } from "vitest";
import { TestSessions } from "../../src/application/test-sessions";

describe("session value isolation", () => {
  it("uses the selected ID, never a service label, and writes nothing for deleted records", async () => {
    const sessions = new TestSessions();
    sessions.create("Bearer TEST_A", ["web", "management"]);
    sessions.create("TEST_B", ["reports"]);
    sessions.create("TEST_C", ["management"]);
    const matches: boolean[] = [];
    const write = async (text: string) => {
      matches.push(text === "Bearer TEST_C");
    };
    expect(await sessions.copyAs("C", "bearer", write)).toBe(true);
    sessions.detach("C", ["management"]);
    expect(sessions.revealForView("C") === undefined).toBe(true);
    expect(await sessions.copyAs("C", "bearer", write)).toBe(false);
    expect(matches).toEqual([true]);
    expect(sessions.revealForView("A") === "TEST_A").toBe(true);
    sessions.clear();
    expect(sessions.revealForView("A") === undefined).toBe(true);
  });
  it("reports denial without forwarding the clipboard exception or the input", async () => {
    const sessions = new TestSessions();
    sessions.create("TEST_A", ["web"]);
    expect(
      await sessions.copyAs("A", "raw", async () => {
        throw new Error("TEST_A");
      }),
    ).toBe(false);
  });
});
