import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const source = readFileSync("public/capture.js", "utf8");
const id = "abcdefghijklmnopabcdefghijklmnop";
const base = `chrome-extension://${id}/`;
const view = { id, url: `${base}popup.html` };
const page = "https://qa.example.test";
const doc = "1234567812344123A123123456789ABC";
const start = ["capture-start", 5, doc];

type Listener = (...args: never[]) => unknown;
function event() {
  const listeners = new Set<Listener>();
  return {
    addListener: (listener: Listener) => void listeners.add(listener),
    removeListener: (listener: Listener) => void listeners.delete(listener),
    size: () => listeners.size,
    emit: async (...args: unknown[]) => {
      const results = await Promise.all(
        [...listeners].map((listener) => listener(...(args as never[]))),
      );
      // A listener may start work that Chrome does not wait for.
      await new Promise((done) => setTimeout(done));
      return results;
    },
  };
}
type Reply = {
  status: string;
  reason?: string;
  limited: boolean;
  selected: string | null;
  apis: {
    id: string;
    rule: string;
    path: string;
    count: number;
    token: string | null;
    fresh: boolean;
    changes: number;
    other: boolean;
  }[];
  tokens: { id: string; api: string; ordinal: number; group: number; uses: number }[];
  recent: string[];
};

/** Memory outlives the worker, as it does in Chrome. Pass it on to simulate a restart. */
function worker(memory: Record<string, unknown> = {}, tabUrl = { current: `${page}/app` }) {
  const events = {
    onSendHeaders: event(),
    onUpdated: event(),
    onRemoved: event(),
    onMessage: event(),
    onStartup: event(),
    onAdded: event(),
  };
  const remove = vi.fn(async () => true);
  const granted = { origins: [] as string[], permissions: [] as string[] };
  // Stands in for the hidden copy page. A closed page loses the message, as in Chrome.
  const clipboard = { texts: [] as string[], open: false, works: true };
  const setBadgeText = vi.fn(async () => {});
  const reload = vi.fn(async () => {});
  const chrome = {
    storage: {
      session: {
        get: async (key: string) => structuredClone({ [key]: memory[key] }),
        set: async (value: object) => void Object.assign(memory, structuredClone(value)),
      },
    },
    webRequest: { onSendHeaders: events.onSendHeaders },
    action: { setBadgeText, setTitle: async () => {} },
    permissions: {
      onAdded: events.onAdded,
      getAll: async () => granted,
      contains: async ({ origins = [], permissions = [] }: Partial<typeof granted>) =>
        origins.every((origin) => granted.origins.includes(origin)) &&
        permissions.every((name) => granted.permissions.includes(name)),
      remove,
    },
    tabs: {
      get: async () => {
        if (!tabUrl.current) throw new Error("No tab");
        return { id: 5, url: tabUrl.current };
      },
      reload,
      onUpdated: events.onUpdated,
      onRemoved: events.onRemoved,
    },
    offscreen: {
      hasDocument: async () => clipboard.open,
      createDocument: async () => {
        if (clipboard.open) throw new Error("Only one hidden page may exist");
        clipboard.open = true;
      },
      closeDocument: async () => {
        clipboard.open = false;
      },
    },
    commands: { onCommand: event(), getAll: async () => [] },
    runtime: {
      id,
      getURL: (path: string) => base + path,
      sendMessage: async ([, text]: [string, string]) => {
        if (!clipboard.open) throw new Error("No receiver");
        if (clipboard.works) clipboard.texts.push(text);
        return clipboard.works;
      },
      onMessage: events.onMessage,
      onStartup: events.onStartup,
    },
  };
  runInNewContext(source, { chrome, crypto, URL, Date, structuredClone, setTimeout });
  function send(message: unknown, sender: object = view) {
    return new Promise<unknown>((resolve) => {
      void events.onMessage
        .emit(message, sender, resolve)
        .then(([handled]) => handled !== true && resolve(undefined));
    });
  }
  const state = async () => (await send("capture-state")) as Reply;
  function request(url: string, authorization?: string, extra: object = {}) {
    return events.onSendHeaders.emit({
      tabId: 5,
      frameId: 0,
      documentId: doc,
      documentLifecycle: "active",
      method: "GET",
      initiator: page,
      timeStamp: Date.now(),
      url: url.startsWith("/") ? page + url : url,
      requestHeaders: authorization ? [{ name: "Authorization", value: authorization }] : [],
      ...extra,
    });
  }
  return {
    ...{ memory, events, granted, clipboard, remove, reload },
    ...{ setBadgeText, send, state, request, tabUrl },
  };
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

it("reads nothing before a view enables a tab", async () => {
  const app = worker();
  await app.request("/api/web/a", "Bearer TEST_BEFORE");
  expect(app.memory).toEqual({});
  expect(await app.state()).toEqual({ status: "off" });
  expect(app.events.onSendHeaders.size()).toBe(0);
});

it("keeps the latest Bearer token for each API of the enabled tab only", async () => {
  const app = worker();
  expect(await app.send(start)).toMatchObject({ status: "on", host: "qa.example.test" });
  await app.request("/api/web/a", "Bearer TEST_ONE");
  await app.request("/api/web/b", "bearer   TEST_ONE");
  await app.request("/api/v2/reports/x", "Bearer TEST_TWO");
  await app.request("https://api.example.test/api/orders/77", "Bearer TEST_ONE");
  // Another tab, another site in the same tab, a preflight, a prerender and a stale event.
  await app.request("/api/web/a", "Bearer TEST_X", { tabId: 6 });
  await app.request("/api/web/a", "Bearer TEST_X", { initiator: "https://other.example.test" });
  await app.request("/api/web/a", "Bearer TEST_X", { method: "OPTIONS" });
  await app.request("/api/web/a", "Bearer TEST_X", { documentLifecycle: "prerender" });
  await app.request("/api/web/a", "Bearer TEST_X", { timeStamp: Date.now() - 1 });
  await app.request("/assets/app.js", "Bearer TEST_X");

  const state = await app.state();
  expect(state.apis.map(({ rule, path, count }) => [rule, path, count])).toEqual([
    ["Web", "/api/web", 2],
    ["Reports", "/api/v2/reports", 1],
    ["Candidate", "/api/orders", 1],
  ]);
  expect(state.tokens.map(({ ordinal, group, uses }) => [ordinal, group, uses])).toEqual([
    [1, 1, 2],
    [2, 2, 1],
    [3, 1, 1],
  ]);
  const values = await Promise.all(
    state.apis.map((api) => app.send(["capture-read", api.token ?? ""])),
  );
  expect(values).toEqual(["TEST_ONE", "TEST_TWO", "TEST_ONE"]);
  // Metadata must never contain a value. Only capture-read returns one.
  expect(JSON.stringify(state)).not.toContain("TEST_");
  expect(JSON.stringify(app.memory)).not.toContain("TEST_X");
});

it("records a change once, keeps previous values and lets the tester remove them", async () => {
  const app = worker();
  await app.send(start);
  for (const value of ["A", "A", "B", "A"]) await app.request("/api/web/x", `Bearer TEST_${value}`);
  let state = await app.state();
  expect(state.apis[0]).toMatchObject({ count: 4, changes: 3 });
  expect(state.recent).toHaveLength(3);
  const [latest, middle, oldest] = state.recent;
  expect(state.tokens.map((token) => token.group)).toEqual([1, 2, 1]);
  await app.send(["capture-drop", latest]);
  expect((await app.state()).recent).toEqual(state.recent);
  await app.send(["capture-drop", middle]);
  expect((await app.state()).recent).toEqual([latest, oldest]);
  expect(await app.send(["capture-read", middle])).toBeNull();
  await app.send("capture-forget");
  state = await app.state();
  expect(state.recent).toEqual([latest]);
  expect(state.tokens).toHaveLength(1);
});

it("bounds values, changes and APIs, and discards other credentials", async () => {
  const app = worker();
  await app.send(start);
  await app.request("/api/web/x", "Basic TEST_BASIC");
  await app.request("/api/web/x", `Bearer ${"x".repeat(16 * 1024 + 1)}`);
  await app.request("/api/web/x", "Bearer TEST A");
  expect((await app.state()).apis[0]).toMatchObject({ token: null, other: true, count: 3 });
  for (let i = 0; i < 14; i++) await app.request("/api/web/x", `Bearer TEST_${i}`);
  expect((await app.state()).recent).toHaveLength(10);
  for (let i = 0; i < 25; i++)
    await app.request(`https://h${i}.example.test/api/web`, "Bearer TEST_H");
  const state = await app.state();
  expect(state.apis).toHaveLength(20);
  expect(state.limited).toBe(true);
  expect(JSON.stringify(app.memory)).not.toContain("BASIC");
});

it("never shows a path that could identify an account", async () => {
  const app = worker();
  await app.send(start);
  for (const path of ["/users%40example.test/x", "/a81f2c/x", "/4411/x", `/${"q".repeat(25)}/x`])
    await app.request(path, "Bearer TEST_A");
  expect((await app.state()).apis.map((api) => api.path)).toEqual(["/{id}/x"]);
});

it("survives a stopped worker, including the request that wakes it", async () => {
  const first = worker();
  await first.send(start);
  await first.request("/api/web/x", "Bearer TEST_A");
  const next = worker(first.memory);
  expect(next.events.onSendHeaders.size()).toBe(1);
  await next.request("/api/web/x", "Bearer TEST_B");
  expect((await next.state()).apis[0]).toMatchObject({ count: 2, changes: 2 });
});

it("asks for a fresh request after a reload, a pause or a sign-in page", async () => {
  const app = worker();
  await app.send(start);
  const fresh = async () => (await app.state()).apis[0]?.fresh;
  await app.request("/api/web/x", "Bearer TEST_A");
  expect(await fresh()).toBe(true);
  await app.request("/api/reports/x", undefined, { documentId: "f".repeat(32) });
  expect(await fresh()).toBe(false);
  await app.request("/api/web/x", "Bearer TEST_A", { documentId: "f".repeat(32) });
  expect(await fresh()).toBe(true);

  // A route change keeps the document. A reload replaces it before any request is seen.
  await app.events.onUpdated.emit(5, { status: "loading", url: `${page}/app/next` });
  expect(await fresh()).toBe(true);
  await app.events.onUpdated.emit(5, { status: "loading" });
  expect(await fresh()).toBe(false);
  await app.request("/api/web/x", "Bearer TEST_A", { documentId: "f".repeat(32) });

  expect(await app.send("capture-pause")).toMatchObject({ status: "paused" });
  expect(app.events.onSendHeaders.size()).toBe(0);
  expect(await app.send("capture-resume")).toMatchObject({ status: "on" });
  expect(app.events.onSendHeaders.size()).toBe(1);
  expect(await fresh()).toBe(false);

  // With host access, wait while the tab visits a sign-in page.
  app.granted.origins = [`${page}/*`];
  app.tabUrl.current = "https://login.example.test/";
  await app.events.onUpdated.emit(5, { status: "loading", url: app.tabUrl.current });
  expect((await app.state()).status).toBe("away");
  app.tabUrl.current = `${page}/app`;
  await app.events.onUpdated.emit(5, { status: "loading", url: app.tabUrl.current });
  expect((await app.state()).status).toBe("on");
});

it.each([
  ["left", "https://elsewhere.example.test/", "onUpdated", [5, { status: "loading" }]],
  ["closed", "", "onRemoved", [5]],
] as const)("clears every value when the tab has %s", async (reason, url, name, args) => {
  const app = worker();
  await app.send(start);
  await app.request("/api/web/x", "Bearer TEST_A");
  app.granted.origins = ["https://api.example.test/*"];
  app.tabUrl.current = url;
  await app.events[name].emit(...args);
  expect(await app.state()).toMatchObject({ status: "ended", reason });
  expect(JSON.stringify(app.memory)).not.toContain("TEST_");
  expect(app.remove).toHaveBeenCalledWith({ origins: ["https://api.example.test/*"] });
  expect(app.events.onSendHeaders.size()).toBe(0);
  expect(app.setBadgeText).toHaveBeenLastCalledWith({ tabId: 5, text: "" });
});

it("stops after an hour without an open view and on Stop", async () => {
  const app = worker();
  await app.send(start);
  await app.request("/api/web/x", "Bearer TEST_A");
  vi.setSystemTime(Date.now() + 60 * 60 * 1000 + 1);
  await app.request("/api/web/x", "Bearer TEST_A");
  expect(app.memory.capture).toMatchObject({ status: "ended", reason: "idle" });
  await app.send(start);
  await app.request("/api/web/x", "Bearer TEST_A");
  expect(await app.send("capture-stop")).toEqual({ status: "off" });
  expect(app.memory).toEqual({ capture: null });
});

it("clears tokens after an idle hour even when the page sends nothing", async () => {
  const app = worker();
  await app.send(start);
  await app.request("/api/web/x", "Bearer TEST_A");
  const token = (await app.state()).apis[0]?.token;
  vi.setSystemTime(Date.now() + 60 * 60 * 1000 + 1);
  expect(await app.send(["capture-read", token])).toBeNull();
  expect(await app.state()).toMatchObject({ status: "ended", reason: "idle" });
  expect(JSON.stringify(app.memory)).not.toContain("TEST_");
});

it("keeps a token that the new page sent before Chrome reported the reload", async () => {
  const app = worker();
  await app.send(start);
  await app.request("/api/web/x", "Bearer TEST_A");
  const now = Date.now();
  await app.request("/api/reports/x", "Bearer TEST_A", { timeStamp: now + 5 });
  vi.setSystemTime(now + 3);
  await app.events.onUpdated.emit(5, { status: "loading" });
  expect((await app.state()).apis.map((api) => api.fresh)).toEqual([false, true]);
});

it("asks for a new token by reloading, and only the new page can answer", async () => {
  const app = worker();
  await app.send(start);
  await app.request("/api/web/orders/77?email=TEST_QUERY", "Bearer TEST_A", { method: "POST" });
  const api = (await app.state()).apis[0]?.id;
  expect(await app.send(["capture-call", api])).toEqual({
    method: "POST",
    path: "/api/web/orders/77",
  });
  expect(JSON.stringify(await app.state())).not.toContain("orders/77");
  expect(JSON.stringify(app.memory)).not.toContain("TEST_QUERY");
  const result = async () => ((await app.state()) as { renewal?: { result: string } }).renewal;

  await app.send(["capture-renew", api]);
  expect(app.reload.mock.calls).toEqual([[5]]);
  expect(await result()).toMatchObject({ api, result: "waiting" });
  // A late request from the old page proves nothing.
  await app.request("/api/web/x", "Bearer TEST_A");
  expect(await result()).toMatchObject({ result: "waiting" });
  const next = { documentId: doc.replaceAll("1", "9") };
  await app.request("/api/reports/x", "Bearer TEST_B", next);
  expect(await result()).toMatchObject({ result: "waiting" });
  await app.request("/api/web/x", "Bearer TEST_A", next);
  expect(await result()).toMatchObject({ result: "same" });
  await app.request("/api/web/x", "Bearer TEST_C", next);
  expect(await result()).toMatchObject({ result: "new" });
  expect(JSON.stringify(await app.state())).not.toContain("TEST_");
});

type Auto = { api: string; result: string; ordinal: number } | null;
const autoOf = async (app: ReturnType<typeof worker>) =>
  ((await app.state()) as unknown as { auto: Auto }).auto;
async function autoCopying() {
  const app = worker();
  app.granted.permissions = ["clipboardWrite"];
  await app.send(start);
  await app.request("/api/web/x", "Bearer TEST_A");
  await app.request("/api/reports/x", "Bearer TEST_R");
  const [web, reports] = (await app.state()).apis.map((api) => api.id);
  return { app, web, reports };
}

it("copies nothing by itself until the tester turns automatic copy on for one API", async () => {
  const { app, web, reports } = await autoCopying();
  await app.request("/api/web/x", "Bearer TEST_B");
  expect(app.clipboard.texts).toEqual([]);
  expect(await autoOf(app)).toBeNull();

  await app.send(["capture-auto", web]);
  expect(await autoOf(app)).toMatchObject({ api: web, result: "waiting" });
  expect(app.setBadgeText).toHaveBeenLastCalledWith({ tabId: 5, text: "COPY" });
  // Neither the token already on screen, a repeat, a reload nor another API is copied.
  await app.request("/api/web/x", "Bearer TEST_B");
  await app.request("/api/web/x", "Bearer TEST_B", { documentId: "f".repeat(32) });
  await app.request("/api/reports/x", "Bearer TEST_S");
  expect(app.clipboard.texts).toEqual([]);
  await app.request("/api/web/x", "Bearer TEST_C");
  expect(app.clipboard).toMatchObject({ texts: ["TEST_C"], open: false });
  expect(await autoOf(app)).toMatchObject({ result: "copied" });
  await app.send("capture-bearer");
  await app.request("/api/web/x", "Bearer TEST_D");
  expect(app.clipboard.texts).toEqual(["TEST_C", "Bearer TEST_D"]);
  expect(JSON.stringify(await app.state())).not.toContain("TEST_");

  // Choosing another API moves it. The first one stops.
  await app.send(["capture-auto", reports]);
  await app.request("/api/web/x", "Bearer TEST_E");
  await app.request("/api/reports/x", "Bearer TEST_T");
  expect(app.clipboard.texts.slice(2)).toEqual(["Bearer TEST_T"]);
});

it("copies the last of several quick changes, one at a time", async () => {
  const { app, web } = await autoCopying();
  await app.send(["capture-auto", web]);
  await Promise.all(
    ["1", "2", "3"].map((name) => app.request("/api/web/x", `Bearer TEST_${name}`)),
  );
  await vi.waitFor(() => expect(app.clipboard.texts.at(-1)).toBe("TEST_3"));
  expect(app.clipboard.open).toBe(false);
});

it.each([
  ["Pause", async (app) => void (await app.send("capture-pause"))],
  ["Stop", async (app) => void (await app.send("capture-stop"))],
  ["turning it off", async (app) => void (await app.send("capture-auto-off"))],
  ["turning off the shortcut", async (app) => void (await app.send("shortcut-off"))],
  ["an idle hour", async () => void vi.setSystemTime(Date.now() + 60 * 60 * 1000 + 1)],
  [
    "leaving the site",
    async (app) => {
      app.tabUrl.current = "https://elsewhere.example.test/";
      await app.events.onUpdated.emit(5, { status: "loading" });
    },
  ],
] as [string, (app: ReturnType<typeof worker>) => Promise<void>][])(
  "automatic copy ends with %s",
  async (_, end) => {
    const { app, web } = await autoCopying();
    await app.send(["capture-auto", web]);
    await end(app);
    await app.request("/api/web/x", "Bearer TEST_LATE");
    expect(app.clipboard.texts).toEqual([]);
    expect(app.setBadgeText).not.toHaveBeenLastCalledWith({ tabId: 5, text: "COPY" });
  },
);

it("waits for Chrome's permission, also when the prompt closed the popup", async () => {
  const { app, web } = await autoCopying();
  app.granted.permissions = [];
  await app.send(["capture-auto", web]);
  await app.request("/api/web/x", "Bearer TEST_B");
  expect(await autoOf(app)).toBeNull();
  // Access to an API host is a different answer.
  await app.events.onAdded.emit({ origins: ["https://api.example.test/*"] });
  expect(await autoOf(app)).toBeNull();
  app.granted.permissions = ["clipboardWrite"];
  await app.events.onAdded.emit({ permissions: ["clipboardWrite"] });
  expect(await autoOf(app)).toMatchObject({ api: web });
  await app.request("/api/web/x", "Bearer TEST_C");
  expect(app.clipboard.texts).toEqual(["TEST_C"]);
});

it("reports a refused copy and keeps working after the worker restarts", async () => {
  const { app, web } = await autoCopying();
  await app.send(["capture-auto", web]);
  app.clipboard.works = false;
  await app.request("/api/web/x", "Bearer TEST_B");
  expect(await autoOf(app)).toMatchObject({ result: "failed" });
  const next = worker(app.memory);
  next.granted.permissions = ["clipboardWrite"];
  await next.request("/api/web/x", "Bearer TEST_C");
  await vi.waitFor(() => expect(next.clipboard.texts).toEqual(["TEST_C"]));
  expect(await autoOf(next)).toMatchObject({ result: "copied" });
});

it("refuses web pages, other extension pages and malformed messages", async () => {
  const app = worker();
  for (const sender of [
    { id: "other", url: view.url },
    { id, url: `${page}/popup.html` },
    { id, url: `${base}guide.html` },
    { id, url: `${base}popup.html#example` },
  ])
    expect(await app.send(start, sender)).toBeUndefined();
  for (const message of [
    null,
    "capture-all",
    "toString",
    ["capture-start", 5],
    ["capture-start", 0, doc],
    ["capture-start", 5, "invalid"],
    [...start, "extra"],
    ["capture-read", "short"],
    ["constructor", "a".repeat(32)],
  ])
    expect(await app.send(message)).toBeUndefined();
  expect(app.memory).toEqual({});
  app.tabUrl.current = "chrome://settings";
  expect(await app.send(start)).toBeNull();
});
