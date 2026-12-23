import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { previewEntry } from "../../src/platform/chrome/missing-entry";

const target = { tabId: 7, windowId: 3, documentId: "doc-a" };
const origin = "https://qa.example.test";
const key = "test-preference";

function fakeStore() {
  const keys = new Set(["unrelated", key]);
  return {
    keys,
    get length() {
      return keys.size;
    },
    key: (i: number) => Array.from(keys)[i] ?? null,
    removeItem: vi.fn((name: string) => keys.delete(name)),
    getItem: vi.fn(() => {
      throw new Error("Unexpected value read");
    }),
  };
}

function fixture() {
  const local = fakeStore();
  const session = fakeStore();
  const events = new EventTarget();
  const page = Object.assign(events, {
    top: events,
    localStorage: local,
    sessionStorage: session,
    setTimeout,
    clearTimeout,
  });
  vi.stubGlobal("window", page);
  vi.stubGlobal("location", { protocol: "https:", origin });
  const tab = { id: target.tabId, windowId: target.windowId, status: "complete" };
  const get = vi.fn(async () => tab);
  type Invocation = { func: (request: unknown) => unknown; args: [unknown] };
  const responses: unknown[] = [];
  const executeScript = vi.fn(async ({ func, args }: Invocation) => {
    const result = func(...args);
    responses.push(result);
    return [{ frameId: 0, documentId: target.documentId, result }];
  });
  vi.stubGlobal("chrome", { tabs: { get }, scripting: { executeScript } });
  const current = vi.fn(() => true);
  const preview = (type: "local" | "session" = "local") => previewEntry(target, type, key, current);
  return { local, session, page, tab, get, executeScript, responses, current, preview };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each(["local", "session"] as const)(
  "checks only the named %s entry, then removes it once",
  async (type) => {
    const test = fixture();
    const selected = test[type];
    const other = type === "local" ? test.session : test.local;
    const snapshot = await test.preview(type);
    expect(snapshot).toMatchObject({ origin, present: true });
    expect(selected.removeItem).not.toHaveBeenCalled();
    expect(await snapshot?.remove()).toBe("removed");
    expect(await snapshot?.remove()).toBe("stale");
    expect(selected.removeItem.mock.calls).toEqual([[key]]);
    expect([...selected.keys]).toEqual(["unrelated"]);
    expect(other.removeItem).not.toHaveBeenCalled();
    expect(selected.getItem).not.toHaveBeenCalled();
    expect(other.getItem).not.toHaveBeenCalled();
    expect(test.responses).toEqual([{ origin, present: true }, "removed"]);
    expect(test.executeScript).toHaveBeenCalledTimes(2);
    for (const [call] of test.executeScript.mock.calls) {
      expect(call).toMatchObject({
        target: { tabId: target.tabId, documentIds: [target.documentId] },
        world: "ISOLATED",
      });
    }
  },
);

it("never removes an entry that was absent at preview or a cancelled preview", async () => {
  const { local, preview } = fixture();
  local.keys.delete(key);
  const missing = await preview();
  expect(missing?.present).toBe(false);
  local.keys.add(key);
  expect(await missing?.remove()).toBe("stale");
  const cancelled = await preview();
  cancelled?.cancel();
  expect(await cancelled?.remove()).toBe("stale");
  expect(local.removeItem).not.toHaveBeenCalled();
});

it("invalidates old previews on replacement, expiry, pagehide and changes to the key", async () => {
  const { local, page, preview } = fixture();
  const first = await preview();
  const second = await preview();
  expect(await first?.remove()).toBe("stale");
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(30_000);
  expect(await second?.remove()).toBe("stale");
  const hidden = await preview();
  page.dispatchEvent(new Event("pagehide"));
  expect(await hidden?.remove()).toBe("stale");
  for (const changed of [key, null]) {
    const pending = await preview();
    page.dispatchEvent(Object.assign(new Event("storage"), { storageArea: local, key: changed }));
    expect(await pending?.remove()).toBe("stale");
  }
  const gone = await preview();
  local.keys.delete(key);
  local.keys.add("another");
  expect(await gone?.remove()).toBe("stale");
  expect(local.removeItem).not.toHaveBeenCalled();
});

it("rechecks the tab and the active view after asynchronous work", async () => {
  const { tab, preview, current, executeScript, local } = fixture();
  const moved = await preview();
  tab.windowId++;
  expect(await moved?.remove()).toBe("stale");
  tab.windowId--;
  const detached = await preview();
  const removing = detached?.remove();
  current.mockReturnValue(false);
  expect(await removing).toBe("stale");
  expect(executeScript).toHaveBeenCalledTimes(2);
  expect(local.removeItem).not.toHaveBeenCalled();
});

it("treats denied access and a different frame or document as unavailable, never as absent", async () => {
  const { executeScript, preview } = fixture();
  const result = { origin, present: false };
  executeScript.mockRejectedValueOnce(new Error("DENIED"));
  expect(await preview()).toBeNull();
  executeScript.mockResolvedValueOnce([{ frameId: 2, documentId: target.documentId, result }]);
  expect(await preview()).toBeNull();
  executeScript.mockResolvedValueOnce([{ frameId: 0, documentId: "doc-b", result }]);
  expect(await preview()).toBeNull();
  executeScript.mockResolvedValueOnce([
    {
      frameId: 0,
      documentId: target.documentId,
      result: { ...result, origin: `${origin}/private` },
    },
  ]);
  expect(await preview()).toBeNull();
  executeScript.mockResolvedValueOnce([
    { frameId: 0, documentId: target.documentId, result: { ...result, extra: "unexpected" } },
  ]);
  expect(await preview()).toBeNull();
});

it("blocks a changed origin and never treats a different store's changes as its own", async () => {
  const { local, session, preview, page } = fixture();
  const changed = await preview();
  vi.stubGlobal("location", { protocol: "https:", origin: "https://other.example.test" });
  expect(await changed?.remove()).toBe("stale");
  expect(local.removeItem).not.toHaveBeenCalled();
  vi.stubGlobal("location", { protocol: "https:", origin });
  const same = await preview("session");
  page.dispatchEvent(Object.assign(new Event("storage"), { storageArea: local, key }));
  expect(await same?.remove()).toBe("removed");
  expect(session.removeItem.mock.calls).toEqual([[key]]);
});

it("never reports success without verifying the entry disappeared", async () => {
  const { local, preview } = fixture();
  local.removeItem.mockReturnValueOnce(false);
  expect(await (await preview())?.remove()).toBe("unconfirmed");
});
