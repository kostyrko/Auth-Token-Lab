import { afterEach, expect, it, vi } from "vitest";
import { EphemeralValues } from "../../src/platform/browser/ephemeral-values";
import { createRecentTokens } from "../../src/ui/popup/recent-tokens";
import type { UI } from "../../src/ui/popup/ui";

// Drive the opt-in through its checkbox without adding a programmatic way to enable retention.
function fixture() {
  const node = {
    append() {},
    setAttribute() {},
    replaceChildren() {},
    remove() {},
    focus() {},
    isConnected: true,
  };
  const toggle = { ...node, checked: false, onchange: () => {} };
  vi.stubGlobal("document", {
    createElement: (tag: string) => (tag === "input" ? toggle : { ...node }),
  });
  const recent = createRecentTokens();
  const ui = { services: [], notify() {} } as unknown as UI;
  recent.render(node as unknown as HTMLElement, ui);
  const optIn = (checked: boolean) => {
    toggle.checked = checked;
    toggle.onchange();
  };
  return { recent, optIn };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps only successful saves after opt-in and isolates each window", () => {
  const { recent, optIn } = fixture();
  expect(recent.enabled).toBe(false);
  recent.remember("TEST_BEFORE", "web");
  expect(recent.size).toBe(0);
  optIn(true);
  recent.remember("BAD INPUT", "web");
  recent.remember("TEST_NO_API", "");
  recent.remember("Bearer TEST_ACCEPTED", "web");
  expect(recent.size).toBe(1);
  expect(JSON.stringify(recent).includes("TEST_ACCEPTED")).toBe(false);
  recent.leave();
  expect(recent.size).toBe(1);
  expect(createRecentTokens()).toMatchObject({ enabled: false, size: 0 });
});

it("drops the oldest value across APIs and prunes unavailable services", () => {
  const { recent, optIn } = fixture();
  const drop = vi.spyOn(EphemeralValues.prototype, "drop");
  optIn(true);
  for (let i = 0; i < 12; i++) {
    recent.remember(`TEST_${i}`, i % 2 === 0 ? "web" : "reports");
  }
  expect(recent.size).toBe(10);
  expect(drop.mock.calls.flat()).toEqual(["A", "B"]);
  recent.prune(["reports"]);
  expect(recent.size).toBe(5);
  expect(drop.mock.calls.flat().sort()).toEqual(["A", "B", "C", "E", "G", "I", "K"]);
  recent.prune([]);
  expect(recent.size).toBe(0);
  expect(drop).toHaveBeenCalledTimes(12);
});

it("forgets retained values and stops collecting on opt-out or session clear", () => {
  const { recent, optIn } = fixture();
  const clear = vi.spyOn(EphemeralValues.prototype, "clear");
  optIn(true);
  recent.remember("TEST_FIRST", "web");
  optIn(false);
  recent.remember("TEST_DISABLED", "web");
  expect(recent).toMatchObject({ enabled: false, size: 0 });
  optIn(true);
  recent.remember("TEST_SECOND", "reports");
  expect(recent.size).toBe(1);
  recent.clear();
  recent.remember("TEST_CLEARED", "web");
  expect(recent).toMatchObject({ enabled: false, size: 0 });
  expect(clear).toHaveBeenCalledTimes(2);
});
