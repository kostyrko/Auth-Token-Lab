import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
type Entry = ReturnType<typeof row>;
let buffer: Entry[];
const getEntriesByType = vi.fn(() => buffer);

function read(attempt = 1, key: Partial<RequestKey> = {}) {
  const result = readResources({ ...session, attempt, ...key });
  if (!isReading(result)) throw new Error("Missing valid reading");
  return result;
}

describe("isolated resource adapter", () => {
  beforeEach(() => {
    buffer = [];
    getEntriesByType.mockReset();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("performance", { getEntriesByType, now: () => 0 });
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
    expect(JSON.stringify(after)).not.toMatch(/MARKER|https|example|\/api|session-a/);
  });

  it("QA-03 keeps B ports and versions separate, combining unknown routes within one origin", () => {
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
      ["Candidate", "", 6, 2],
    ]);
    expect(new Set(groups.map((g) => g.id)).size).toBe(6);
    expect(JSON.stringify(groups)).not.toMatch(/MARKER|example|\/api|https/);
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
    expect(read().groups.map((g) => [g.rule, g.version, g.count])).toEqual([
      ["Web", "", 2],
      ["Management", "", 1],
      ["Reports", "", 1],
      ["Management", "v1", 1],
      ["Reports", "v2", 1],
      ["Candidate", "", 10],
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
    expect(JSON.stringify(snapshot)).not.toMatch(/MARKER|example|https?|start|\/api/);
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
});

describe("reading allowlist", () => {
  const group = { id: "a".repeat(32), count: 1, ordinal: 1, rule: "Web", version: "" };
  const good = { epoch: "b".repeat(32), partial: false, groups: [group] };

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
