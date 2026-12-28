import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDiscovery } from "../../src/platform/chrome/discovery";
import { isReading, type RequestKey, readResources } from "../../src/platform/chrome/read";
import { expectedA, expectedB } from "../fixtures/expected";
import { scenarios } from "../fixtures/scenarios";

const O1 = "https://first.example.test";
const O2 = `${O1}:8443`;
const origins = { O1, O2, O3: `${O1}:9443` };
const session = { session: "session-a", opened: 100 };
const workspace = { session: "workspace-a", opened: 200, workspace: true };
const row = (name: string, startTime = 0, initiatorType = "fetch") => ({
  name,
  startTime,
  initiatorType,
});
type Entry = ReturnType<typeof row> & { responseStatus?: number };
let buffer: Entry[];
let now = 0;
const getEntriesByType = vi.fn(() => buffer);
const lost = { state: "lost", count: 0, statuses: [], limited: true };
const started = { state: "started", count: 0, statuses: [], limited: false };

function read(attempt = 1, key: Partial<RequestKey> = {}) {
  const result = readResources({ ...session, attempt, ...key });
  if (!isReading(result, key.check)) throw new Error("Missing valid reading");
  return result;
}

function firstGroup(attempt = 1) {
  const group = read(attempt).groups[0];
  if (!group) throw new Error("Missing test group");
  return group.id;
}

function observe(
  attempt: number,
  id: string,
  action: "start" | "finish",
  key: Partial<RequestKey> = {},
) {
  return read(attempt, { ...key, check: { action, id } }).check;
}

describe("isolated resource adapter", () => {
  beforeEach(() => {
    buffer = [];
    now = 0;
    getEntriesByType.mockReset();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("performance", { getEntriesByType, timeOrigin: 1000, now: () => now });
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "__atlIndex");
    for (const key of Object.keys(globalThis))
      if (key.startsWith("__atlWorkspaceIndex_")) Reflect.deleteProperty(globalThis, key);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("QA-02 replaces the A snapshot and keeps IDs stable through two refreshes", () => {
    const entries = expectedA.map(({ path, initiator, step }) => row(O1 + path, step, initiator));
    buffer = entries.slice(0, 5);
    const before = read();
    expect(before.partial).toBe(false);
    expect(before.groups.map((g) => [g.rule, g.count])).toEqual([
      ["Web", 2],
      ["Management", 1],
      ["Reports", 1],
    ]);
    buffer = entries;
    const after = read(2);
    expect(after.groups.map((g) => g.count)).toEqual([3, 1, 1]);
    expect(after.groups.map((g) => g.id)).toEqual(before.groups.map((g) => g.id));
    expect(read(3)).toEqual(after);
    expect(getEntriesByType).toHaveBeenCalledTimes(3);
    expect(getEntriesByType).toHaveBeenCalledWith("resource");
    expect(JSON.stringify(after)).not.toMatch(/MARKER|session-a/);
  });

  it("QA-03 keeps B ports, versions and unfamiliar addresses separate", () => {
    // Only the main frame's timing buffer is passed to the function.
    buffer = expectedB
      .filter((e) => e.frame === "main")
      .map((e) => row(origins[e.origin] + e.path, e.step, e.initiator));
    const { groups } = read();
    expect(groups.map((g) => [g.rule, g.version, g.ordinal, g.count])).toEqual([
      ["Web", "", 1, 2],
      ["Web", "", 2, 1],
      ["Management", "", 3, 1],
      ["Web", "v1", 4, 1],
      ["Web", "v2", 5, 1],
      ["Candidate", "", 6, 1],
      ["Candidate", "", 7, 1],
    ]);
    expect(new Set(groups.map((g) => g.id)).size).toBe(7);
    expect(JSON.stringify(groups)).not.toMatch(/MARKER/);
  });

  it("matches complete case-sensitive segments and leaves encoded separators untouched", () => {
    buffer = [
      "/api/web",
      "/api/web/orders/91",
      "/api/management",
      "/api/reports/",
      "/api/v1/management/15",
      "/api/v2/reports",
      "/api/webhook",
      "/api/Web",
      "/API/web",
      "/api/web%2Forders",
      "/api%2Fweb",
      "/api/v3/web",
      "/api/v2/custom",
      "/other/api/reports",
      "/graphql",
      "/payload.json",
    ].map((path) => row(O1 + path));
    const { groups } = read();
    const known = groups.filter((g) => g.rule !== "Candidate");
    expect(known.map((g) => [g.rule, g.version, g.count])).toEqual([
      ["Web", "", 2],
      ["Management", "", 1],
      ["Reports", "", 1],
      ["Management", "v1", 1],
      ["Reports", "v2", 1],
    ]);
    const others = groups.filter((g) => g.rule === "Candidate");
    expect(others.map((g) => [g.path, g.count])).toEqual([
      ["/api/webhook", 1],
      ["/api/web", 2],
      ["/api", 1],
      ["/{id}", 2],
      ["/api/v3/web", 1],
      ["/api/v2/custom", 1],
      ["/other", 1],
      ["/graphql", 1],
    ]);
  });

  it("drops credentials, parameters and fragments and normalises only default ports", () => {
    buffer = [
      row(`${O1}/api/web/start`),
      row(
        "https://USER_MARKER:PASS_MARKER@FIRST.example.test:443/api/web/PATH_MARKER?test=URL_MARKER#FRAGMENT_MARKER",
      ),
      row("http://first.example.test:80/api/web"),
      row("http://first.example.test/api/web"),
      row(`${O2}/api/web`),
      row("https://other.example.test/api/web"),
    ];
    const snapshot = read();
    expect(snapshot.groups.map((g) => g.count)).toEqual([2, 2, 1, 1]);
    expect(JSON.stringify(snapshot)).not.toMatch(/MARKER|start|[?#@]/);
  });

  it("ignores malformed inputs, non-HTTP resources, disallowed initiators and static files", () => {
    buffer = [
      row("malformed"),
      row("/relative"),
      row("data:,ignored"),
      row("file:///api/web"),
      ...["img", "iframe", "beacon", "script", "other", "navigation"].map((kind) =>
        row(`${O1}/api/web`, 1, kind),
      ),
      ...[
        "svg",
        "GIF",
        "WebP",
        "jpeg",
        "PNG",
        "avif",
        "ico",
        "map",
        "css",
        "mjs",
        "js",
        "otf",
        "woff2",
        "ttf",
        "bmp",
      ].map((ext) => row(`${O1}/api/web/test.${ext}?v=4`)),
    ];
    expect(read()).toMatchObject({ groups: [], partial: false });
    buffer = [row(`${O1}/api/web/start`)];
    expect(read(2).groups.map((g) => g.rule)).toEqual(["Web"]);
  });

  it("QA-06 counts 500 entries before filtering and never edits the buffer", () => {
    buffer = Array.from({ length: 500 }, () => row(`${O1}/skip.css`));
    expect(read()).toMatchObject({ partial: false, groups: [] });
    buffer.unshift(row(`${O1}/api/web`));
    Object.freeze(buffer);
    expect(read(2)).toMatchObject({ partial: true, groups: [] });
    expect(buffer).toHaveLength(501);
    buffer = [];
    expect(read(3)).toMatchObject({ partial: false, groups: [] });
  });

  it("selects the most recent 20 of the 21 groups in the 520-entry fixture", () => {
    buffer = scenarios.limit.steps.map((e, i) => row(origins[e.origin] + e.path, i));
    const snapshot = read();
    expect(snapshot.partial).toBe(true);
    // Last 500 entries start at slot 20 and end at slot 15 of a 21-slot cycle.
    expect(snapshot.groups.map((g) => g.ordinal)).toEqual([
      17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 21, 20, 19,
    ]);
    expect(snapshot.groups.map((g) => g.count)).toEqual([...Array(17).fill(24), 23, 23, 23]);
  });

  it("ranks by last start time and preserves buffer order at equal times", () => {
    buffer = Array.from({ length: 21 }, (_, i) => row(`https://host${i}.example.test/api/web`, 8));
    buffer.push(row("https://host20.example.test/api/web", 10));
    const result = read();
    expect(result.partial).toBe(true);
    expect(result.groups.map((g) => g.ordinal)).toEqual([
      21,
      ...Array.from({ length: 19 }, (_, i) => i + 1),
    ]);
    expect(result.groups[0]?.count).toBe(2);
  });

  it("QA-18 preserves identities on reorder and rotates the epoch on inactivity or a new session", () => {
    buffer = [row(`${O1}/api/web`), row(`${O1}/api/management`)];
    const first = read();
    vi.advanceTimersByTime(299_999);
    buffer.reverse();
    const reordered = read(2);
    expect(reordered.groups).toEqual([...first.groups].reverse());
    vi.advanceTimersByTime(1);
    expect(read(3)).toEqual(reordered);
    vi.advanceTimersByTime(300_000);
    const expired = read(4);
    expect(expired.epoch).not.toBe(first.epoch);
    expect(expired.groups[0]?.id).not.toBe(reordered.groups[0]?.id);
    const next = read(1, { session: "session-b", opened: 200 });
    expect(next.epoch).not.toBe(expired.epoch);
    expect(readResources({ ...session, attempt: 7 })).toBeNull();
    expect(read(2, { session: "session-b", opened: 200 })).toEqual(next);
  });

  it("rotates the map only when a new identity would exceed 500", () => {
    buffer = Array.from({ length: 500 }, (_, i) => row(`https://host${i}.example.test/api/web`, i));
    const full = read();
    expect(read(2)).toEqual(full);
    buffer = [row("https://host499.example.test/api/web"), row(`${O1}/api/web`)];
    const next = read(3);
    expect(next.epoch).not.toBe(full.epoch);
    expect(next.groups.map((g) => g.ordinal)).toEqual([1, 2]);
    expect(next.groups[0]?.id).not.toBe(full.groups[0]?.id);
  });

  it("rejects stale reads without consulting the buffer and clears identities on Stop", () => {
    buffer = [row(`${O1}/api/web`)];
    const first = read(2);
    for (const attempt of [1, 2]) expect(readResources({ ...session, attempt })).toBeNull();
    expect(readResources({ ...session, attempt: 4, stop: true })).toBeNull();
    expect(readResources({ ...session, attempt: 3 })).toBeNull();
    expect(getEntriesByType).toHaveBeenCalledTimes(1);
    expect(read(5).epoch).not.toBe(first.epoch);
  });

  it("keeps toolbar and separate window identities independent through refresh and Stop", () => {
    buffer = [row(`${O1}/api/web`)];
    const toolbar = read();
    const detached = read(1, workspace);
    expect(detached.epoch).not.toBe(toolbar.epoch);
    expect(detached.groups[0]?.id).not.toBe(toolbar.groups[0]?.id);
    expect(read(2, { workspace: false })).toEqual(toolbar);
    expect(read(2, workspace)).toEqual(detached);

    expect(readResources({ ...session, attempt: 3, stop: true })).toBeNull();
    expect(read(3, workspace)).toEqual(detached);
    const reopened = read(1, { session: "session-b", opened: 300 });
    expect(readResources({ ...workspace, attempt: 5, stop: true })).toBeNull();
    expect(readResources({ ...workspace, attempt: 4 })).toBeNull();
    expect(read(2, { session: "session-b", opened: 300 })).toEqual(reopened);
    expect(read(6, workspace).epoch).not.toBe(detached.epoch);
  });

  it("lets two separate windows refresh and stop without disrupting each other", () => {
    buffer = [row(`${O1}/api/web`)];
    const toolbar = read();
    const first = read(1, workspace);
    const next = { ...workspace, session: "workspace-b", opened: 300 };
    const second = read(1, next);
    expect(second.epoch).not.toBe(first.epoch);
    expect(read(2, workspace)).toEqual(first);
    expect(readResources({ ...workspace, attempt: 3, stop: true })).toBeNull();
    expect(readResources({ ...workspace, attempt: 2 })).toBeNull();
    expect(read(2, next)).toEqual(second);
    expect(read(2)).toEqual(toolbar);
    vi.advanceTimersByTime(300_000);
    expect(vi.getTimerCount()).toBe(0);
    expect(Object.keys(globalThis).filter((k) => k.startsWith("__atlWorkspaceIndex_"))).toEqual([]);
  });

  it("expires the separate window index without expiring a more recent toolbar refresh", () => {
    buffer = [row(`${O1}/api/web`)];
    const toolbar = read();
    const detached = read(1, workspace);
    vi.advanceTimersByTime(299_999);
    expect(read(2)).toEqual(toolbar);
    vi.advanceTimersByTime(1);
    expect(vi.getTimerCount()).toBe(1);
    expect(read(3)).toEqual(toolbar);
    expect(read(2, workspace).groups[0]?.id).not.toBe(detached.groups[0]?.id);
    vi.advanceTimersByTime(300_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("contains exception details and preserves the previous expiry timer", () => {
    const initial = read();
    getEntriesByType.mockImplementationOnce(() => {
      throw new Error("SYNTHETIC_EXCEPTION");
    });
    expect(readResources({ ...session, attempt: 2 })).toBeNull();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(300_000);
    expect(read(3).epoch).not.toBe(initial.epoch);
  });

  it("binds observations to the verified original frame and rejects a substituted epoch", async () => {
    const source = { tabId: 7, documentId: "doc-a", windowId: 3 };
    const event = { addListener: vi.fn(), removeListener: vi.fn() };
    let replaced = false;
    const calls: RequestKey[] = [];
    vi.stubGlobal("chrome", {
      tabs: {
        get: async () => ({ id: source.tabId, windowId: source.windowId, url: O1 }),
        onDetached: event,
        onRemoved: event,
        onReplaced: event,
        onUpdated: event,
      },
      scripting: {
        executeScript: async (input: { target: unknown; world: unknown; args?: RequestKey[] }) => {
          expect(input.target).toEqual({ tabId: source.tabId, documentIds: [source.documentId] });
          expect(input.world).toBe("ISOLATED");
          const key = input.args?.[0];
          if (key) calls.push(key);
          const reading = key ? readResources(key) : undefined;
          if (reading && replaced) reading.epoch = "c".repeat(32);
          return [{ frameId: 0, documentId: source.documentId, result: key ? reading : true }];
        },
      },
    });
    const discovery = createDiscovery(() => {}, source);
    buffer = [row(`${O1}/api/web`)];
    const initial = await discovery.read();
    if (!initial?.ok || !initial.value.groups[0]) throw new Error("Missing verified group");
    const id = initial.value.groups[0].id;
    const start = { action: "start" as const, id };
    const finish = { action: "finish" as const, id };
    expect(await discovery.read(finish)).toMatchObject({ ok: true, value: { check: lost } });
    expect(calls.at(-1)).not.toHaveProperty("check");
    expect(await discovery.read(start)).toMatchObject({ ok: true, value: { check: started } });
    discovery.pause();
    discovery.resume();
    expect(await discovery.read(finish)).toMatchObject({ ok: true, value: { check: lost } });
    expect(calls.at(-1)).not.toHaveProperty("check");
    expect(await discovery.read(start)).toMatchObject({ ok: true, value: { check: started } });
    replaced = true;
    expect(await discovery.read(finish)).toEqual({ ok: false, error: "Read failed" });
    discovery.dispose();
  });

  it("observes only new requests from the selected origin, path group and version", () => {
    const url = `${O1}/api/v1/web/PATH_MARKER?access=TOKEN_MARKER#URL_MARKER`;
    const forbidden = vi.fn(() => {
      throw new Error("Should not inspect this status");
    });
    const ignored = (entry: Entry) =>
      Object.defineProperty(entry, "responseStatus", { get: forbidden });
    const status = vi.fn(() => 403);
    now = 10;
    buffer = [ignored(row(url, 2))];
    const id = firstGroup();
    expect(observe(2, id, "start")).toEqual(started);
    now = 100;
    buffer.push(
      ignored(row(url, 10)), // equal to the baseline
      ignored(row(url, 9)), // completed later but started earlier
      ignored(row(url, 11, "img")),
      ignored(row(`${O1}/api/v1/web/icon.png`, 12)),
      ignored(row(`${O1}/api/v2/web`, 13)),
      ignored(row(`${O1}/api/v1/reports`, 14)),
      ignored(row(`${O2}/api/v1/web`, 15)),
      { ...row(url, 24), responseStatus: 200 },
      Object.defineProperty(row(url, 22, "xmlhttprequest"), "responseStatus", { get: status }),
      { ...row(url, 23), responseStatus: 401 },
    );
    expect(read(3)).not.toHaveProperty("check");
    expect(status).not.toHaveBeenCalled();
    const finish = read(4, { check: { action: "finish", id } });
    expect(finish.check).toEqual({
      state: "finished",
      count: 3,
      statuses: [403, 401, 200],
      limited: false,
    });
    expect(JSON.stringify(finish)).not.toMatch(/MARKER|startTime|responseStatus/);
    expect(observe(5, id, "finish")).toEqual(lost);
    expect(read(6)).not.toHaveProperty("check");
    expect(status).toHaveBeenCalledTimes(1);
    expect(forbidden).not.toHaveBeenCalled();
  });

  it("keeps two starts independent and evicts the oldest on a new selection", () => {
    const url = (group: string) => `${O1}/api/${group}`;
    buffer = ["web", "reports", "management"].map((group) => row(url(group)));
    const [web, reports, management] = read().groups.map((g) => g.id);
    if (!web || !reports || !management) throw new Error("Missing groups");
    expect(observe(2, web, "start")).toEqual(started);
    buffer.push({ ...row(url("reports"), 1), responseStatus: 503 });
    now = 2;
    expect(observe(3, reports, "start")).toEqual(started);
    buffer.push(
      { ...row(url("web"), 3), responseStatus: 204 },
      { ...row(url("reports"), 4), responseStatus: 401 },
    );
    now = 5;
    expect(observe(4, web, "finish")?.statuses).toEqual([204]);
    expect(observe(5, reports, "finish")?.statuses).toEqual([401]);
    expect(observe(6, web, "start")).toEqual(started);
    expect(observe(7, reports, "start")).toEqual(started);
    buffer.push({ ...row(url("web"), 6), responseStatus: 401 });
    now = 7;
    expect(observe(8, web, "start")).toEqual(started);
    expect(observe(9, management, "start")).toEqual(started);
    expect(observe(10, reports, "finish")).toEqual(lost);
    expect(observe(11, web, "finish")).toEqual({ ...started, state: "finished" });
    expect(observe(12, management, "finish")).toEqual({ ...started, state: "finished" });
  });

  it("reports unavailable statuses, missing entries and the 500-entry and 10-status limits", () => {
    const url = `${O1}/api/web`;
    buffer = [row(url)];
    const id = firstGroup();
    observe(2, id, "start");
    now = 10;
    buffer.push(row(url, 1));
    for (const [i, responseStatus] of [0, 99, 100, 599, 600, 234.5, Number.NaN].entries())
      buffer.push({ ...row(url, i + 2), responseStatus });
    expect(observe(3, id, "finish")).toEqual({
      state: "finished",
      count: 8,
      statuses: [0, 0, 0, 100, 599, 0, 0, 0],
      limited: true,
    });
    observe(4, id, "start");
    now = 20;
    buffer = [{ ...row(url, 15), responseStatus: 200 }];
    expect(observe(5, id, "finish")).toEqual({
      state: "finished",
      count: 1,
      statuses: [200],
      limited: true,
    });
    observe(6, id, "start");
    now = 600;
    buffer.push(
      ...Array.from({ length: 510 }, (_, i) => ({
        ...row(url, i + 21),
        responseStatus: 100 + (i % 500),
      })),
    );
    expect(observe(7, id, "finish")).toEqual({
      state: "finished",
      count: 500,
      statuses: [110, 111, 112, 113, 114, 115, 116, 117, 118, 119],
      limited: true,
    });
  });

  it("loses the marker on timeout, a vanished group, a replaced epoch or a different owner", () => {
    const url = `${O1}/api/web`;
    buffer = [row(url)];
    const id = firstGroup();
    expect(observe(2, "f".repeat(32), "start")).toEqual(lost);
    expect(observe(3, id, "start")).toEqual(started);
    expect(observe(1, id, "finish", workspace)).toEqual(lost);
    now = 300_000;
    expect(observe(4, id, "finish")).toEqual(lost);
    expect(observe(5, id, "start")).toEqual(started);
    buffer = [];
    expect(read(6).groups).toEqual([]);
    buffer = [row(url)];
    expect(observe(7, id, "finish")).toEqual(lost);
    expect(observe(8, id, "start")).toEqual(started);
    vi.advanceTimersByTime(300_000);
    expect(observe(9, id, "finish")).toEqual(lost);
    expect(observe(10, id, "start")).toEqual(lost);
    const next = firstGroup(11);
    expect(observe(12, next, "start")).toEqual(started);
    expect(observe(1, next, "finish", { session: "session-b", opened: 200 })).toEqual(lost);
    expect(
      readResources({ ...session, attempt: 13, check: { action: "finish", id: next } }),
    ).toBeNull();
  });
});

describe("reading allowlist", () => {
  const group = {
    id: "a".repeat(32),
    count: 1,
    last: 5,
    ordinal: 1,
    rule: "Web",
    version: "",
    origin: O1,
    path: "/api/web",
  };
  const good = { epoch: "b".repeat(32), partial: false, groups: [group] };

  it("accepts statuses only on an explicit finish with bounded counts and plain entries", () => {
    const start = { action: "start" as const, id: group.id };
    const finish = { action: "finish" as const, id: group.id };
    const check = { state: "finished", count: 1, statuses: [200], limited: false };
    const result = { ...good, check };
    expect(isReading(result, finish)).toBe(true);
    expect(isReading(result)).toBe(false);
    expect(isReading(result, start)).toBe(false);
    expect(isReading({ ...good, check: started }, start)).toBe(true);
    expect(isReading({ ...good, check: started }, finish)).toBe(false);
    expect(isReading({ ...good, groups: [], check: lost }, finish)).toBe(true);
    expect(isReading(result, { ...finish, id: "c".repeat(32) })).toBe(false);
    expect(isReading({ ...result, partial: true }, finish)).toBe(false);
    expect(isReading(good, finish)).toBe(false);
    const getter = vi.fn(() => 200);
    for (const delta of [
      { url: "URL_MARKER" },
      { state: "lost" },
      { limited: 1 },
      { count: -1 },
      { count: 0 },
      { count: 2, statuses: [200, 201] },
      { count: 501, statuses: Array(10).fill(200), limited: true },
      { statuses: [] },
      { statuses: Array(1) },
      { statuses: Object.assign([200], { extra: 1 }) },
      { statuses: Object.defineProperty([200], 0, { get: getter }) },
      ...[0, 99, 600, 201.5, "401", Number.NaN, null].map((status) => ({ statuses: [status] })),
    ])
      expect(isReading({ ...good, check: { ...check, ...delta } }, finish)).toBe(false);
    expect(getter).not.toHaveBeenCalled();
  });

  it("rejects missing, extended, accessor and sparse structures without reading extra fields", () => {
    const get = vi.fn(() => {
      throw new Error("SYNTHETIC_EXCEPTION");
    });
    const withGetter = Object.defineProperty({ ...group }, "rule", { get });
    const sparse = Array(1);
    expect(isReading(good)).toBe(true);
    for (const value of [
      null,
      {},
      [good],
      Object.create(good),
      { ...good, url: "URL_MARKER" },
      { ...good, [Symbol()]: true },
      { ...good, groups: Object.assign([group], { extra: true }) },
      { ...good, groups: [{ ...group, alias: "ALIAS_MARKER" }] },
      { ...good, groups: [withGetter] },
      { ...good, groups: sparse },
      { ...good, groups: [{ id: group.id, rule: "Web" }] },
      { ...good, groups: null },
      { ...good, partial: 1 },
      { ...good, epoch: "URL_MARKER" },
    ])
      expect(isReading(value)).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });

  it("accepts only a plain origin and an address without private parts", () => {
    const candidate = { ...group, rule: "Candidate" };
    for (const path of ["", "/{id}", "/orders", "/api/v2/sales-orders", "/{id}/reports", "/oauth2"])
      expect(isReading({ ...good, groups: [{ ...candidate, path }] }), path).toBe(true);
    for (const delta of [
      ...[`${O1}/private`, "https://user@app.example.test", "chrome://settings", "", 7].map(
        (origin) => ({ origin }),
      ),
      ...["orders", "/orders?q=1", "/orders#x", "/user/7", "/a@b.test", "/a%40b", "/", 7].map(
        (path) => ({ path }),
      ),
      { path: `/${"long/".repeat(40)}` },
    ])
      expect(isReading({ ...good, groups: [{ ...candidate, ...delta }] })).toBe(false);
    expect(isReading({ ...good, groups: [{ ...group, path: "/orders" }] })).toBe(false);
    expect(isReading({ ...good, groups: [{ ...group, version: "v1" }] })).toBe(false);
  });

  it("checks rules, versions, ordinals, counter totals and identifier uniqueness", () => {
    for (const delta of [
      { id: "bad" },
      { id: good.epoch },
      { id: "z".repeat(32) },
      { rule: "Unknown" },
      { version: "v3" },
      { version: "v1", rule: "Candidate" },
      { ordinal: 0 },
      { ordinal: 501 },
      { ordinal: 1.5 },
      { count: "1" },
      { count: 0 },
      { count: 501 },
      { count: Number.NaN },
      { last: -1 },
      { last: 1.5 },
      { last: "5" },
    ])
      expect(isReading({ ...good, groups: [{ ...group, ...delta }] })).toBe(false);
    const second = { ...group, id: "c".repeat(32), ordinal: 500, count: 499 };
    expect(isReading({ ...good, groups: [group, second] })).toBe(true);
    for (const delta of [{ id: group.id }, { ordinal: 1 }, { count: 500 }])
      expect(isReading({ ...good, groups: [group, { ...second, ...delta }] })).toBe(false);
    const groups = Array.from({ length: 21 }, (_, i) => ({
      ...group,
      id: i.toString(16).padStart(32, "0"),
      ordinal: i + 1,
    }));
    expect(isReading({ ...good, groups })).toBe(false);
  });
});
