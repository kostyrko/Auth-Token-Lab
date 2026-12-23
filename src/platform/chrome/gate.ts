export type Target = { tabId: number; documentId: string; windowId: number; site?: string };
export type Failure = "Unavailable" | "Denied" | "Context lost" | "Read failed" | "Timeout";
export type Outcome<T> = { ok: true; value: T } | { ok: false; error: Failure };
type Inspect = (source?: Target) => Promise<Target>;
class Rejected extends Error {
  reason: Failure;
  constructor(reason: Failure) {
    super(reason);
    this.reason = reason;
  }
}
export async function inspectTab(source?: Target): Promise<Target> {
  const api = globalThis.chrome;
  if (!api?.tabs || !api.scripting) throw new Rejected("Unavailable");
  // A separate window's active tab is the extension itself. Never fall back
  // to a different page if the original tab moved or its document changed.
  const tab = source
    ? await api.tabs.get(source.tabId).catch(() => undefined)
    : (await api.tabs.query({ active: true, currentWindow: true }))[0];
  if (source && (tab?.id !== source.tabId || tab.windowId !== source.windowId))
    throw new Rejected("Context lost");
  if (!tab?.id || !tab.url || !/^https?:\/\//.test(tab.url)) throw new Rejected("Unavailable");
  const frames = await api.scripting
    .executeScript({
      target: source
        ? { tabId: source.tabId, documentIds: [source.documentId] }
        : { tabId: tab.id, frameIds: [0] },
      world: "ISOLATED",
      func: () => true,
    })
    .catch(() => {
      throw new Rejected("Denied");
    });
  const frame = frames[0];
  if (frames.length !== 1 || frame?.frameId !== 0 || !frame.documentId || frame.result !== true)
    throw new Rejected("Read failed");
  return {
    tabId: tab.id,
    documentId: frame.documentId,
    windowId: tab.windowId,
    site: new URL(tab.url).host,
  };
}
/** Find the current document of a tab the tester already chose. Refuse a different site. */
export async function relink(previous: Target, site: string): Promise<Target | undefined> {
  try {
    const tab = await chrome.tabs.get(previous.tabId);
    if (tab.status === "loading" || !tab.url || new URL(tab.url).host !== site) return;
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: previous.tabId, frameIds: [0] },
      world: "ISOLATED",
      func: () => true,
    });
    if (!frame?.documentId || frame.result !== true) return;
    return { tabId: previous.tabId, windowId: tab.windowId, documentId: frame.documentId, site };
  } catch {
    return;
  }
}
function same(a: Target, b: Target) {
  return a.tabId === b.tabId && a.documentId === b.documentId && a.windowId === b.windowId;
}

export function createGate(onLoss: () => void, inspect: Inspect = inspectTab, source?: Target) {
  let bound = source;
  let generation = 0;
  let paused = false;
  let stopped = false;
  let attempt = 0;
  let pending = false;
  function cancel() {
    generation++;
    pending = false;
  }
  function invalidate() {
    if (stopped || (!bound && !pending)) return;
    cancel();
    bound = undefined;
    stopped = true;
    onLoss();
  }
  async function limited<T>(work: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        work(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Rejected("Timeout")), 2000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  async function read<T>(
    collect: (target: Target, attempt: number) => Promise<T>,
  ): Promise<Outcome<T> | undefined> {
    if (stopped || paused) return;
    const id = ++generation;
    const index = ++attempt;
    pending = true;
    try {
      const value = await limited(async () => {
        const before = await inspect(source);
        if (id !== generation) return;
        if (bound && !same(bound, before)) throw new Rejected("Context lost");
        bound = before;
        const result = await collect(before, index);
        if (id !== generation) return;
        const after = await inspect(source).catch(() => {
          throw new Rejected("Context lost");
        });
        if (!same(before, after)) throw new Rejected("Context lost");
        return result;
      });
      if (id === generation && value !== undefined) return { ok: true, value };
    } catch (e) {
      if (id !== generation) return;
      const error = e instanceof Rejected ? e.reason : "Read failed";
      if (error === "Context lost" || (bound && (error === "Denied" || error === "Unavailable"))) {
        invalidate();
        return;
      }
      if (error === "Denied" || error === "Unavailable") stopped = true;
      return { ok: false, error };
    } finally {
      if (id === generation) cancel();
    }
  }
  async function verify() {
    const id = generation;
    if (stopped || paused || !bound || pending) return false;
    const current = await limited(() => inspect(source)).catch(() => undefined);
    if (id !== generation) return false;
    if (current && same(current, bound)) return true;
    invalidate();
    return false;
  }
  // Keep the session only while the original document is still the one on the page.
  async function recheck() {
    const expected = bound;
    const current = await limited(() => inspect(source)).catch(() => undefined);
    if (stopped || bound !== expected || !expected) return;
    if (!current || !same(current, expected)) invalidate();
  }
  function watch() {
    const tabs = globalThis.chrome?.tabs;
    if (!tabs) return () => {};
    const activated = ({ tabId, windowId }: chrome.tabs.OnActivatedInfo) => {
      if (!bound || (bound.windowId === windowId && bound.tabId !== tabId)) invalidate();
    };
    const removed = (tabId: number) => {
      if (tabId === bound?.tabId) invalidate();
    };
    const replaced = (_: number, previous: number) => removed(previous);
    const updated = (id: number, change: chrome.tabs.OnUpdatedInfo) => {
      if (change.status !== "loading" || id !== bound?.tabId) return;
      // A route change inside a single-page app also reports "loading", with a new URL.
      if (change.url) void recheck();
      else invalidate();
    };
    if (source) tabs.onDetached.addListener(removed);
    else tabs.onActivated.addListener(activated);
    tabs.onUpdated.addListener(updated);
    tabs.onRemoved.addListener(removed);
    tabs.onReplaced.addListener(replaced);
    return () => {
      if (source) tabs.onDetached.removeListener(removed);
      else tabs.onActivated.removeListener(activated);
      tabs.onUpdated.removeListener(updated);
      tabs.onRemoved.removeListener(removed);
      tabs.onReplaced.removeListener(replaced);
    };
  }
  return {
    read,
    verify,
    target: () => (pending || paused || stopped ? undefined : bound),
    watch,
    invalidate,
    pause() {
      paused = true;
      cancel();
    },
    resume() {
      paused = false;
    },
    stop() {
      stopped = true;
      cancel();
      const last = bound;
      bound = undefined;
      return last && { target: last, attempt: ++attempt };
    },
  };
}
