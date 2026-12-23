import { afterEach, expect, it, vi } from "vitest";
import { createGate, relink, type Target } from "../../src/platform/chrome/gate";

const a = { tabId: 5, windowId: 1, documentId: "doc-a" };
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function slow<T>() {
  let finish!: (value: T) => void;
  const wait = new Promise<T>((resolve) => {
    finish = resolve;
  });
  return { finish, wait };
}
it.each([
  { ...a, documentId: "doc-b" },
  { ...a, tabId: 7 },
])("drops results on replacement", async (next) => {
  const lost = vi.fn();
  const gate = createGate(lost, vi.fn().mockResolvedValueOnce(a).mockResolvedValue(next));
  expect(await gate.read(async () => 1)).toBeUndefined();
  expect(lost).toHaveBeenCalledOnce();
  expect(await gate.verify()).toBe(false);
});
it("pauses, resumes with a new attempt, and refuses stale completion", async () => {
  const gate = createGate(vi.fn(), async () => a);
  const old = slow<number>();
  const first = gate.read(() => old.wait);
  await Promise.resolve();
  gate.pause();
  const collect = vi.fn(async (_: Target, n: number) => n);
  expect(await gate.read(collect)).toBeUndefined();
  gate.resume();
  expect(await gate.read(collect)).toEqual({ ok: true, value: 2 });
  old.finish(1);
  expect(await first).toBeUndefined();
  expect(collect).toHaveBeenCalledOnce();
});
it("cancels before collection and only reopens with a new gate", async () => {
  const guard = slow<Target>();
  const gate = createGate(vi.fn(), () => guard.wait);
  const collect = vi.fn(async () => 1);
  const first = gate.read(collect);
  gate.stop();
  guard.finish(a);
  await first;
  await gate.read(collect);
  expect(collect).not.toHaveBeenCalled();
  expect(await createGate(vi.fn(), async () => a).read(collect)).toEqual({ ok: true, value: 1 });
});
it("times out without follow-up requests or overwriting a newer read", async () => {
  vi.useFakeTimers();
  const inspect = vi.fn(async () => a);
  const gate = createGate(vi.fn(), inspect);
  const old = slow<number>();
  const first = gate.read(() => old.wait);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await first).toEqual({ ok: false, error: "Timeout" });
  old.finish(3);
  await vi.advanceTimersByTimeAsync(1);
  expect(inspect).toHaveBeenCalledOnce();
  expect(await gate.read(async () => 4)).toEqual({ ok: true, value: 4 });
});
it("checks again before binding", async () => {
  let doc = a;
  const gate = createGate(vi.fn(), async () => doc);
  await gate.read(async () => 1);
  expect(await gate.verify()).toBe(true);
  doc = { ...a, documentId: "reload" };
  expect(await gate.verify()).toBe(false);
});
it("never scans a different tab or document if the source changed before the window opened", async () => {
  const query = vi.fn();
  const get = vi
    .fn()
    .mockResolvedValue({ id: a.tabId, windowId: a.windowId, url: "https://site.test/" });
  const executeScript = vi
    .fn()
    .mockResolvedValue([{ frameId: 0, documentId: "replacement", result: true }]);
  vi.stubGlobal("chrome", { tabs: { query, get }, scripting: { executeScript } });
  const lost = vi.fn();
  const collect = vi.fn(async () => 1);
  const read = () => createGate(lost, undefined, a).read(collect);
  expect(await read()).toBeUndefined();
  expect(executeScript).toHaveBeenCalledWith(
    expect.objectContaining({ target: { tabId: a.tabId, documentIds: [a.documentId] } }),
  );
  get.mockResolvedValueOnce({ id: a.tabId, windowId: 8, url: "https://site.test/" });
  expect(await read()).toBeUndefined();
  get.mockRejectedValueOnce(new Error("Tab closed"));
  expect(await read()).toBeUndefined();
  expect(get).toHaveBeenCalledWith(a.tabId);
  expect(query).not.toHaveBeenCalled();
  expect(executeScript).toHaveBeenCalledOnce();
  expect(lost).toHaveBeenCalledTimes(3);
  expect(collect).not.toHaveBeenCalled();
});
it("separates unavailable, denied and failed and never forwards exception text", async () => {
  const query = vi.fn().mockResolvedValue([{ id: 1, url: "chrome://settings/" }]);
  const executeScript = vi.fn().mockRejectedValue(new Error("PRIVATE"));
  vi.stubGlobal("chrome", { tabs: { query }, scripting: { executeScript } });
  const read = vi.fn(async () => 1);
  expect(await createGate(vi.fn()).read(read)).toEqual({ ok: false, error: "Unavailable" });
  query.mockResolvedValue([{ id: 1, url: "https://site.test/" }]);
  const gate = createGate(vi.fn());
  expect(await gate.read(read)).toEqual({ ok: false, error: "Denied" });
  await gate.read(read);
  expect(executeScript).toHaveBeenCalledOnce();
  executeScript.mockResolvedValue([{ frameId: 2 }]);
  expect(await createGate(vi.fn()).read(read)).toEqual({ ok: false, error: "Read failed" });
  expect(read).not.toHaveBeenCalled();
});
it("keeps the session on a route change and ends it on a new document", async () => {
  type Update = (id: number, change: { status?: string; url?: string }) => void;
  let update: Update | undefined;
  const event = { addListener() {}, removeListener() {} };
  vi.stubGlobal("chrome", {
    tabs: {
      onDetached: event,
      onRemoved: event,
      onReplaced: event,
      onUpdated: { addListener: (listener: Update) => (update = listener), removeListener() {} },
    },
  });
  const lost = vi.fn();
  let current: Target = a;
  const gate = createGate(lost, async () => current, a);
  gate.watch();
  await gate.read(async () => 1);
  update?.(a.tabId, { status: "loading", url: "https://site.test/next" });
  await new Promise((done) => setTimeout(done));
  expect(lost).not.toHaveBeenCalled();
  expect(gate.target()).toEqual(a);
  current = { ...a, documentId: "doc-b" };
  update?.(a.tabId, { status: "loading", url: "https://site.test/other" });
  await new Promise((done) => setTimeout(done));
  expect(lost).toHaveBeenCalledOnce();
});
it("reconnects only to the same tab while it shows the same site", async () => {
  const get = vi.fn(async () => ({ id: 5, windowId: 3, url: "https://site.test/after" }));
  const executeScript = vi.fn(async () => [{ frameId: 0, documentId: "doc-b", result: true }]);
  vi.stubGlobal("chrome", { tabs: { get }, scripting: { executeScript } });
  expect(await relink(a, "site.test")).toEqual({
    tabId: 5,
    windowId: 3,
    documentId: "doc-b",
    site: "site.test",
  });
  expect(await relink(a, "other.test")).toBeUndefined();
  expect(executeScript).toHaveBeenCalledOnce();
  get.mockRejectedValueOnce(new Error("Closed"));
  expect(await relink(a, "site.test")).toBeUndefined();
});
