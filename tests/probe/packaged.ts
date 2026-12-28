// Run from the repository root with a fresh dist. One real toolbar click
// grants activeTab on A. The controller never requests extra permissions.
import { realpathSync } from "node:fs";
import { type BrowserContext, chromium, type Page } from "@playwright/test";
import manifest from "../../public/manifest.json" with { type: "json" };
import { startFixtures } from "../fixtures/server.ts";

type Row = [label: string, requests: number];
const initial: Row[] = [
  ["Web API", 2],
  ["Management API", 1],
  ["Reports API", 1],
];
const advanced: Row[] = [
  ["Web API", 3],
  ["Management API", 1],
  ["Reports API", 1],
];
const collisions: Row[] = [
  ["Web API #1", 2],
  ["Web API #2", 1],
  ["Management API", 1],
  ["Web API v1", 1],
  ["Web API v2", 1],
  // Unfamiliar addresses. The host has a new port in every run, so compare the end.
  ["/api/webhook", 1],
  ["/api/custom", 1],
];
// The last 500 entries start at slot 20 of the 21-slot cycle. Slot 16
// is the oldest group. All retained labels need the ordinal suffix.
const limit: Row[] = [
  ["Management API #17", 24],
  ["Web API #16", 24],
  ["Management API v2 #15", 24],
  ["Management API v1 #14", 24],
  ["Web API v2 #13", 24],
  ["Web API v1 #12", 24],
  ["Reports API #11", 24],
  ["Management API #10", 24],
  ["Web API #9", 24],
  ["Management API v2 #8", 24],
  ["Management API v1 #7", 24],
  ["Web API v2 #6", 24],
  ["Web API v1 #5", 24],
  ["Reports API #4", 24],
  ["Management API #3", 24],
  ["Web API #2", 24],
  ["Management API v2 #1", 24],
  ["Management API v1 #21", 23],
  ["Web API v2 #20", 23],
  ["Web API v1 #19", 23],
];

let stage = "startup";
function verify(condition: unknown): asserts condition {
  if (!condition) throw new Error();
}

async function controller(context: BrowserContext) {
  const page = context.pages()[0];
  verify(page);
  await page.goto("chrome://extensions/");
  const item = page.locator("extensions-item").filter({ hasText: manifest.name });
  const id = await item.getAttribute("id");
  verify(id && /^[a-p]{32}$/.test(id));
  await item.getByRole("button", { name: "Details" }).click();
  const pin = page
    .locator("extensions-detail-view")
    .locator("#pin-to-toolbar, #pin-to-toolbar-toggle, #pin-to-toolbar-container cr-toggle");
  if ((await pin.count()) && (await pin.first().getAttribute("aria-pressed")) !== "true")
    await pin.first().click();
  await page.goto(`chrome-extension://${id}/${manifest.action.default_popup}`);
  return page;
}

async function open(control: Page) {
  await control.evaluate(async () =>
    chrome.action.openPopup({ windowId: (await chrome.windows.getCurrent()).id }),
  );
}

async function close(control: Page) {
  await control.evaluate(() => chrome.extension.getViews({ type: "popup" })[0]?.close());
  await control.waitForFunction(
    () => chrome.extension.getViews({ type: "popup" }).length === 0,
    undefined,
    { polling: 100 },
  );
}

async function click(control: Page, label: string) {
  const clicked = await control.evaluate((name) => {
    const doc = chrome.extension.getViews({ type: "popup" })[0]?.document;
    const button =
      doc &&
      Array.from(doc.querySelectorAll("button")).find((b) => b.textContent === name && !b.disabled);
    if (!button) return false;
    button.click();
    return true;
  }, label);
  verify(clicked);
}

async function check(control: Page, rows: Row[], status = "", first = false) {
  const ready = await control.waitForFunction(
    ({ rows, status }) => {
      const popup = chrome.extension.getViews({ type: "popup" })[0];
      const doc = popup?.document;
      const main = doc?.querySelector("main");
      if (!popup || !doc || !main?.querySelector("h2") || main.textContent.includes("Finding APIs"))
        return false;
      const buttons = Array.from(main.querySelectorAll("button"));
      const action = (name: string) => buttons.find((button) => button.textContent === name);
      const alerts = Array.from(main.querySelectorAll("p"), (node) => node.textContent);
      const actual = Array.from(main.querySelectorAll(".api-item"));
      const match =
        rows.length === actual.length &&
        rows.every(([name, count], index) => {
          const row = actual[index];
          const title = row?.querySelector("strong")?.textContent;
          const confidence = name.startsWith("/") ? "Candidate" : "Known prefix";
          return (
            (name.startsWith("/") ? title?.endsWith(name) : title === name) &&
            row?.querySelector(".badge")?.textContent === "Unassigned" &&
            row?.querySelector(".small")?.textContent ===
              `Detected · ${confidence} · ${count} request${count === 1 ? "" : "s"}`
          );
        });
      const text = doc.documentElement.outerHTML;
      const safe =
        !/MARKER|SYNTHETIC_EXCEPTION|https?:\/\//i.test(text) &&
        !popup.localStorage.length &&
        !popup.sessionStorage.length;
      const blocked = status === "Unavailable on this page" || status === "Detection stopped";
      const failed = status === "Timeout" || status === "Read failed";
      const paused = status === "Paused";
      const expected = status
        ? alerts.some((line) => line.startsWith(status))
        : !alerts.some((line) =>
            /^(?:Paused|Partial|Read failed|Timeout|Unavailable|Access denied|Detection stopped|No observations)/.test(
              line,
            ),
          );
      const controls = blocked
        ? !action("Refresh APIs") && !action("Retry") && !action("Pause") && !action("Resume")
        : failed
          ? !!action("Retry")
          : paused
            ? !!action("Refresh APIs")?.disabled && !!action("Resume")
            : action("Refresh APIs")?.disabled === false;
      if (!safe) return "privacy";
      if (!expected) return "status";
      if (!match) return "rows";
      if (
        !controls ||
        !action("Add service alias") ||
        doc.querySelector("#mode")?.textContent !== "Demo"
      )
        return "actions";
      if (main.querySelector(".token-card")) return "session";
      return "pass";
    },
    { rows, status },
    { timeout: first ? 150_000 : 8_000, polling: 100 },
  );
  const result = await ready.jsonValue();
  if (result !== "pass") {
    stage = `${stage} · ${result}`;
    throw new Error();
  }
}

type Mode = "pass" | "fail" | "hold";
type Probe = { mode: Mode; reads: number; release?: () => void };
type Harness = typeof globalThis & { probe: Probe };

// Intercept only this disposable popup's resource read. Identity checks
// and Stop cleanup always go to the browser. Delays hold the real reply.
async function installFaults(control: Page) {
  await control.evaluate(() => {
    const popup = chrome.extension.getViews({ type: "popup" })[0] as Window & typeof globalThis;
    const api = popup.chrome.scripting;
    type Call = { args?: { stop?: boolean }[] };
    const run = api.executeScript.bind(api) as (call: Call) => Promise<unknown>;
    const state: Probe = { mode: "pass", reads: 0 };
    (globalThis as Harness).probe = state;
    const intercepted = async (call: Call) => {
      const key = call.args?.[0];
      if (!key || key.stop) return run(call);
      state.reads++;
      const mode = state.mode;
      state.mode = "pass";
      if (mode === "fail") throw new Error("SYNTHETIC_EXCEPTION");
      const reply = await run(call);
      if (mode === "hold")
        await new Promise<void>((resolve) => {
          state.release = resolve;
        });
      return reply;
    };
    Object.defineProperty(api, "executeScript", { configurable: true, value: intercepted });
  });
}

async function trigger(control: Page, mode: Mode) {
  await control.evaluate((mode) => {
    (globalThis as Harness).probe.mode = mode;
  }, mode);
  await click(control, "Refresh APIs");
  if (mode === "hold")
    await control.waitForFunction(() => !!(globalThis as Harness).probe.release, undefined, {
      polling: 50,
    });
}

async function release(control: Page, expected: number) {
  const count = await control.evaluate(async () => {
    const probe = (globalThis as Harness).probe;
    if (!probe.release) return -1;
    probe.release();
    delete probe.release;
    await new Promise((resolve) => setTimeout(resolve, 150));
    return probe.reads;
  });
  verify(count === expected);
}

async function testFaults(control: Page) {
  stage = "QA-04 controlled failure";
  await installFaults(control);
  await trigger(control, "fail");
  await check(control, [], "Read failed");
  await click(control, "Retry");
  await check(control, advanced);
  console.log("QA-04 simulated failure and manual retry PASS");

  stage = "QA-17 timeout";
  await trigger(control, "hold");
  await check(control, [], "Timeout");
  await release(control, 3);
  await check(control, [], "Timeout");
  await click(control, "Retry");
  await check(control, advanced);
  stage = "QA-17 pause";
  await trigger(control, "hold");
  await click(control, "Pause");
  await check(control, advanced, "Paused");
  await release(control, 5);
  await check(control, advanced, "Paused");
  await click(control, "Resume");
  await check(control, advanced);
  stage = "QA-17 stop";
  await trigger(control, "hold");
  await click(control, "Stop");
  await check(control, [], "Detection stopped");
  await release(control, 7);
  await check(control, [], "Detection stopped");
  await close(control);
  console.log("QA-17 delayed reply, timeout, Pause, Resume and Stop PASS");
}

async function reloadDuringRead(control: Page, page: Page) {
  stage = "QA-05 reopening";
  await open(control);
  await check(control, advanced);
  await installFaults(control);
  await trigger(control, "hold");
  stage = "QA-05 reload";
  await page.reload();
  await page.locator("#status[data-state=ready]").waitFor();
  await release(control, 1);
  verify(
    await control.evaluate(() => {
      const popup = chrome.extension.getViews({ type: "popup" })[0];
      return !popup?.document.querySelector(".api-item,.token-card");
    }),
  );
  await close(control);
  await open(control);
  await check(control, initial);
  await close(control);
  console.log("QA-05 delayed old result discarded and fresh snapshot after reload PASS");
}

async function run(context: BrowserContext) {
  const workers = new Set(context.serviceWorkers().map((worker) => worker.url()));
  context.on("serviceworker", (worker) => workers.add(worker.url()));
  let records = 0;
  let external = 0;
  const app = await startFixtures(() => records++);
  try {
    await context.route(/^https?:\/\//, (route) => {
      const request = route.request();
      const allowed = Object.values(app.origins).includes(new URL(request.url()).origin);
      if (
        allowed &&
        (request.isNavigationRequest() || !request.frame().url().startsWith("chrome-extension:"))
      )
        return route.continue();
      external++;
      return route.abort();
    });
    context.setDefaultTimeout(10_000);
    const control = await controller(context);
    const installWorker = new URL("install.js", control.url()).href;
    const page = await context.newPage();
    const visit = async (name: string) => {
      await page.goto(name === "protected" ? "chrome://extensions/" : `${app.origins.O1}/${name}`);
      if (name !== "protected")
        await page.locator("#status[data-state=ready]").waitFor({ timeout: 25_000 });
      await page.bringToFront();
    };
    stage = "A fixture";
    await visit("a");
    await control.evaluate(async () => {
      const { id } = await chrome.windows.getCurrent();
      if (id !== undefined) await chrome.windows.update(id, { focused: true });
    });
    console.log("Isolated Chromium", context.browser()?.version());
    console.log("Click the pinned Auth Token Lab icon once. Keep the popup focused.");
    stage = "QA-02 first click";
    await check(control, initial, "", true);
    stage = "QA-02 refresh";
    await page.evaluate(() => window.dispatchEvent(new Event("atl:advance")));
    await page.locator("#status[data-state=advanced]").waitFor();
    await check(control, initial);
    for (let i = 0; i < 2; i++) {
      await click(control, "Refresh APIs");
      await check(control, advanced);
    }
    verify(records === 6);
    console.log("QA-02 counts 2/1/1, 3/1/1, 3/1/1 PASS");
    await testFaults(control);
    await reloadDuringRead(control, page);
    const variants: [string, Row[], string][] = [
      ["b", collisions, ""],
      ["redirect", [["Web API", 1]], ""],
      ["empty", [], "No observations"],
      ["cleared", [], "No observations"],
      ["limit", limit, "Partial results"],
      ["protected", [], "Unavailable on this page"],
    ];
    for (const [name, rows, status] of variants) {
      stage = `fixture ${name}`;
      await visit(name);
      await open(control);
      await check(control, rows, status);
      await close(control);
      console.log(name, rows.length, "groups PASS");
    }
    stage = "fixture and privacy totals";
    verify(Number(records) === 544 && external === 0);
    for (const url of workers) verify(url === installWorker);
    verify(
      await control.evaluate(
        async () => !(await indexedDB.databases()).length && !(await caches.keys()).length,
      ),
    );
    console.log(
      "QA-03/04/06 PASS · 544 local fixture requests · no blocked requests or stored entries observed",
    );
  } finally {
    await app.close();
  }
}

try {
  const directory = realpathSync("dist");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: false,
    args: [`--load-extension=${directory}`, `--disable-extensions-except=${directory}`],
  });
  const watchdog = setTimeout(() => void context.close().catch(() => {}), 240_000);
  try {
    await run(context);
  } finally {
    clearTimeout(watchdog);
    await context.close();
  }
} catch {
  process.exitCode = 1;
  console.error("Packaged probe FAIL", stage);
}
