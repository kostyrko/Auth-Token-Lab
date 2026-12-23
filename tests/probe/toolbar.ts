// Run with --headed for the visible toolbar. The popup is browser-hosted.
// Actions are programmatic, including keyboard events and clipboard responses.
import { realpathSync } from "node:fs";
import { chromium, type Page } from "@playwright/test";
import manifest from "../../public/manifest.json" with { type: "json" };

const scenarios = ["modes", "split", "replace", "reset", "reopen"] as const;
type Scenario = (typeof scenarios)[number];

async function inspect(control: Page, scenario: Scenario) {
  await control.evaluate(async () => {
    const { id } = await chrome.windows.getCurrent();
    if (id === undefined) throw new Error("Missing test window");
    await chrome.windows.update(id, { focused: true });
    await chrome.action.openPopup({ windowId: id });
  });
  await control.waitForFunction(
    () => {
      const popup = chrome.extension.getViews({ type: "popup" })[0];
      const main = popup?.document.querySelector("main");
      return (
        popup?.document.readyState === "complete" &&
        main?.textContent.includes("Unavailable on this page")
      );
    },
    undefined,
    { polling: 100 },
  );
  const result = await control.evaluate(async (scenario) => {
    const popup = chrome.extension.getViews({ type: "popup" })[0] as Window & typeof globalThis;
    const doc = popup.document;
    let stage = "startup";
    function verify(value: unknown): asserts value {
      if (!value) throw new Error();
    }
    function get<E extends HTMLElement = HTMLElement>(selector: string) {
      const node = doc.querySelector<E>(selector);
      verify(node);
      return node;
    }
    const turn = (ms = 40) => new Promise<void>((resolve) => popup.setTimeout(resolve, ms));
    const writers: boolean[] = [];
    const fake = Object.freeze({
      async writeText(value: string) {
        writers.push(value === "TEST_C");
        if (scenario !== "split") throw new Error("Synthetic denial");
      },
    });
    function click(label: string) {
      if (label.startsWith("Copy"))
        verify(Object.getOwnPropertyDescriptor(popup.navigator, "clipboard")?.value === fake);
      const button = Array.from(doc.querySelectorAll("button")).find(
        (item) => (item.getAttribute("aria-label") ?? item.textContent) === label && !item.disabled,
      );
      verify(button);
      button.click();
    }
    function key(node: Element, name: string) {
      node.dispatchEvent(
        new popup.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
      );
    }
    function owners(...labels: string[]) {
      const badges = Array.from(
        doc.querySelectorAll(".api-item .badge"),
        (badge) => badge.textContent,
      );
      verify(badges.length === labels.length && labels.every((label, i) => badges[i] === label));
    }
    function masked() {
      return (
        !doc.body.textContent.includes("TEST_C") &&
        !doc.querySelector(".token-value code[tabindex]")
      );
    }
    async function demo() {
      click("Demo");
      get("#continue").click();
      await turn();
      owners("Session A", "Session A", "Session B");
      verify(
        get("#mode").textContent === "Exit Demo" && !doc.body.textContent.includes("LongAlias"),
      );
    }
    function checkClock(outcome: string, verdict: string, at: number, end: number | null) {
      const report = JSON.parse(get('[data-testid="simulation-json"]').textContent);
      verify(
        get('[data-testid="simulation-outcome"]').textContent === outcome &&
          report.outcome === outcome &&
          report.verdict === verdict &&
          report.scenario.input.atSec === at &&
          report.scenario.input.expSec === end &&
          report.serverEvidence === "NOT_OBSERVED" &&
          report.mode === "SIMULATION" &&
          report.scenario.kind === "TIME" &&
          get("main").textContent.includes("Server response not observed"),
      );
    }
    let violations = 0;
    doc.addEventListener("securitypolicyviolation", () => violations++);
    try {
      // Install an own, non-configurable property BEFORE any copy actions.
      Object.defineProperty(popup.navigator, "clipboard", { value: fake });
      verify(popup.innerWidth === 440 && popup.innerHeight <= 600);
      verify(
        !doc.querySelector(".api-item,.token-card") &&
          masked() &&
          get("#mode").textContent === "Demo",
      );
      verify(
        popup.performance
          .getEntriesByType("resource")
          .every((entry) => new URL(entry.name).protocol === "chrome-extension:"),
      );
      if (scenario === "modes") {
        stage = "long alias";
        click("Add service alias");
        const alias = get<HTMLInputElement>('main input[type="text"]');
        verify(doc.activeElement === alias && alias.labels?.length);
        alias.value = "LongAlias".padEnd(48, "x");
        key(alias, "Enter");
        verify(get(".api-item strong").textContent.length === 48);
        click("Demo");
        get("#cancel").click();
        await turn();
        verify(
          get(".api-item strong").textContent.length === 48 && get("#mode").textContent === "Demo",
        );
        for (const theme of ["Light", "Dark"]) {
          stage = "theme and focus";
          click("Settings");
          const select = get<HTMLSelectElement>("main select");
          select.value = theme;
          select.dispatchEvent(new popup.Event("change", { bubbles: true }));
          verify(doc.documentElement.dataset.theme === theme.toLowerCase());
          key(select, "Escape");
          const settings = get("#settings");
          verify(
            doc.activeElement === settings &&
              popup.getComputedStyle(settings).outlineStyle === "solid",
          );
          stage = "enlarged layout";
          doc.documentElement.style.fontSize = "17px";
          for (const button of doc.querySelectorAll("button")) button.style.fontSize = "16px";
          await turn(250);
          verify(popup.getComputedStyle(doc.documentElement).fontSize === "17px");
          const main = get("main");
          main.scrollTop = main.scrollHeight;
          verify(
            main.clientHeight > 50 &&
              main.scrollWidth <= main.clientWidth &&
              doc.body.scrollWidth <= popup.innerWidth &&
              get("nav").getBoundingClientRect().bottom <= main.getBoundingClientRect().top + 1 &&
              main.getBoundingClientRect().bottom <=
                get("footer").getBoundingClientRect().top + 1 &&
              main.scrollHeight - main.clientHeight - main.scrollTop <= 1 &&
              get("footer").getBoundingClientRect().bottom <= popup.innerHeight + 1,
          );
        }
        stage = "Demo boundaries";
        await demo();
        click("Exit Demo");
        get("#continue").click();
        await turn();
        verify(!doc.querySelector(".api-item,.token-card") && get("#mode").textContent === "Demo");
        stage = "time outcomes";
        click("Simulator");
        click("exp − 1s");
        click("Preview JSON");
        checkClock("IN_WINDOW", "PASS", 59, 60);
        click("At exp");
        checkClock("EXPIRED", "PASS", 60, 60);
        const clock = get<HTMLSelectElement>(".simulation select");
        clock.value = "missing";
        clock.dispatchEvent(new popup.Event("change", { bubbles: true }));
        const offset = get<HTMLInputElement>('.simulation input[type="number"]');
        offset.value = "59";
        offset.dispatchEvent(new popup.Event("input", { bubbles: true }));
        click("Evaluate");
        click("Preview JSON");
        checkClock("UNKNOWN", "UNASSESSED", 59, null);
      } else if (scenario === "split" || scenario === "replace") {
        stage = "demo assignment";
        await demo();
        get(".token-card summary").click();
        const split = scenario === "split";
        if (split) {
          click("Detach Management API");
          owners("Session A", "Unassigned", "Session B");
          click("Assign test token");
        } else {
          click("Change Management API");
          click("All services using A");
        }
        get<HTMLInputElement>('input[type="password"]').value = "TEST_C";
        click(split ? "Assign" : "Replace assignment");
        await turn();
        owners(split ? "Session A" : "Session C", "Session C", "Session B");
        verify(masked());
        stage = "fake writer";
        click("Copy token");
        await turn();
        verify(writers.length === 1 && writers[0] && masked());
        const message = get("#notice").textContent;
        if (split) verify(message === "Copied token only");
        else {
          verify(message.includes("Clipboard blocked") && !message.includes("copied"));
          stage = "manual selection";
          click("Reveal");
          get(".token-value code").focus();
          verify(popup.getSelection()?.toString() === "TEST_C");
          click("Session B");
          verify(masked());
          click("Session C");
          click("Reveal");
          verify(get(".token-value code").textContent === "TEST_C");
          stage = "ten second expiry";
          await turn(9000);
          verify(!masked());
          await turn(1300);
          verify(masked());
        }
      } else {
        if (scenario === "reset") {
          stage = "clear active session";
          await demo();
          click("Simulator");
          click("At exp");
          click("Export");
          click("Preview JSON");
          verify(doc.querySelector('[data-testid="export-preview"]'));
          click("Clear session");
          get("#continue").click();
          await turn();
          verify(!doc.querySelector(".token-card,.api-item"));
        }
        stage = "no previous activity";
        click("History");
        verify(
          Array.from(doc.querySelectorAll(".history-entry code")).every(
            (entry) => entry.textContent === "Unavailable",
          ),
        );
        click("Export");
        verify(
          get("main").textContent.includes("Run a simulation first") && !doc.querySelector("pre"),
        );
      }
      stage = "offline checks";
      verify(violations === 0 && !popup.localStorage.length && !popup.sessionStorage.length);
      return "pass";
    } catch {
      return stage;
    }
  }, scenario);
  if (result !== "pass") return result;
  await control.evaluate(() => chrome.extension.getViews({ type: "popup" })[0]?.close());
  await control.waitForFunction(
    () => !chrome.extension.getViews({ type: "popup" }).length,
    undefined,
    { polling: 100 },
  );
  return "pass";
}

let stage = "offline profile";
try {
  const dist = realpathSync("dist");
  const headless = !process.argv.includes("--headed");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless,
    args: [`--load-extension=${dist}`, `--disable-extensions-except=${dist}`],
  });
  const watchdog = setTimeout(() => void context.close().catch(() => {}), 60_000);
  try {
    const workers = new Set(context.serviceWorkers().map((worker) => worker.url()));
    context.on("serviceworker", (worker) => workers.add(worker.url()));
    let traffic = 0;
    let errors = 0;
    context.on("console", (message) => {
      if (message.type() === "error") errors++;
    });
    context.on("weberror", () => errors++);
    context.on("request", (request) => {
      if (/^https?:/.test(request.url())) traffic++;
    });
    context.setDefaultTimeout(7500);
    await context.setOffline(true);
    const control = await context.newPage();
    await control.goto("chrome://extensions/");
    const id = await control
      .locator("extensions-item")
      .filter({ hasText: manifest.name })
      .getAttribute("id");
    if (!id || !/^[a-p]{32}$/.test(id)) throw new Error();
    await control.goto(`chrome-extension://${id}/${manifest.action.default_popup}`);
    await control.bringToFront();
    const permissions = await control.evaluate(() => chrome.runtime.getManifest().permissions);
    if (permissions?.sort().join() !== "activeTab,scripting") throw new Error();
    console.log(
      "Programmatic toolbar",
      context.browser()?.version(),
      headless ? "headless" : "headed",
      "· modeled clipboard only",
    );
    for (const scenario of scenarios) {
      stage = scenario;
      const result = await inspect(control, scenario);
      if (result !== "pass") {
        stage += ` · ${result}`;
        throw new Error();
      }
      console.log(scenario, "PASS");
    }
    stage = "network and browser errors";
    if (traffic || errors) throw new Error();
    for (const url of workers) {
      if (url !== `chrome-extension://${id}/install.js`) throw new Error("Unexpected worker");
    }
    console.log(
      "QA-01/08/14/15/22/24/34 automated checks PASS · no native typing, zoom or clipboard access",
    );
  } finally {
    clearTimeout(watchdog);
    await context.close();
  }
} catch {
  process.exitCode = 1;
  console.error("Offline toolbar FAIL", stage);
}
