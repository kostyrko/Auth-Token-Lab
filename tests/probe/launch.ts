import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { transformWithOxc } from "vite";
import { startFixtures } from "../fixtures/server.ts";

const directory = mkdtempSync(join(tmpdir(), "atl-proof-"));
const source = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const manifest = JSON.parse(source("../../public/manifest.json"));
// This isolated discovery probe packages only its own popup.
delete manifest.background;
delete manifest.icons;
delete manifest.action.default_icon;
manifest.permissions = ["activeTab", "scripting"];
manifest.name = "ATL Probe";
writeFileSync(join(directory, "manifest.json"), JSON.stringify(manifest));
const bundle = `${source("../../src/platform/chrome/read.ts")}\n${source("./probe.ts").replace(/^import .*$/m, "")}`;
writeFileSync(join(directory, "probe.js"), (await transformWithOxc(bundle, "probe.ts")).code);
writeFileSync(
  join(directory, "probe.css"),
  "body{width:326px;margin:12px;font:15px system-ui}button{padding:9px}pre{font:13px monospace}output{display:block;margin:10px 0}",
);
writeFileSync(
  join(directory, "popup.html"),
  '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="probe.css"><button>Refresh APIs</button><output>Reading</output><pre></pre><script type="module" src="probe.js"></script>',
);
const app = await startFixtures(() => {});
const context = await chromium.launchPersistentContext("", {
  headless: false,
  channel: "chromium",
  args: [`--load-extension=${directory}`, `--disable-extensions-except=${directory}`],
});
try {
  const control = context.pages()[0];
  if (!control) throw new Error("Missing browser");
  await control.goto("chrome://extensions/");
  const item = control.locator("extensions-item").filter({ hasText: manifest.name });
  const id = await item.getAttribute("id");
  await item.getByRole("button", { name: "Details" }).click();
  const pin = control
    .locator("extensions-detail-view")
    .locator("#pin-to-toolbar, #pin-to-toolbar-toggle, #pin-to-toolbar-container cr-toggle");
  if ((await pin.count()) && (await pin.first().getAttribute("aria-pressed")) !== "true")
    await pin.first().click();
  await control.goto(`chrome-extension://${id}/popup.html`);
  const page = await context.newPage();
  console.log("Isolated profile", context.browser()?.version());
  const variants = ["a", "b", "redirect", "empty", "cleared", "limit", "protected"];
  for (let round = 1; round <= 3; round++) {
    for (const variant of variants) {
      await page.goto(
        variant === "protected" ? "chrome://extensions/" : `${app.origins.O1}/${variant}`,
      );
      if (variant !== "protected") await page.locator("#status[data-state=ready]").waitFor();
      await page.bringToFront();
      if (variant === "a") console.log("Click the toolbar icon", round, variant);
      else
        await control.evaluate(async () =>
          chrome.action.openPopup({ windowId: (await chrome.windows.getCurrent()).id }),
        );
      for (let n = 1; n <= (variant === "a" ? 3 : 1); n++) {
        const snapshot = await control.waitForFunction(
          (index) => {
            const [popup] = chrome.extension.getViews({ type: "popup" });
            const label = popup?.document.querySelector("output")?.textContent;
            if (!label || (!label.endsWith(`read ${index}`) && label !== "Unavailable"))
              return false;
            return { label, groups: popup?.document.querySelector("pre")?.textContent };
          },
          n,
          { timeout: 240000, polling: 150 },
        );
        const result = await snapshot.jsonValue();
        if (!result) throw new Error("Missing observation");
        console.log(variant, result.label, result.groups?.split("\n").slice(0, 6).join(" | "));
        if (variant === "a" && n === 1) {
          await page.evaluate(() => window.dispatchEvent(new Event("atl:advance")));
          await page.locator("#status[data-state=advanced]").waitFor();
        }
        if (result.label === "Unavailable") break;
        if (variant === "a" && n < 3)
          await control.evaluate(() =>
            chrome.extension
              .getViews({ type: "popup" })[0]
              ?.document.querySelector("button")
              ?.click(),
          );
      }
      await control.evaluate(() => chrome.extension.getViews({ type: "popup" })[0]?.close());
      await control.waitForFunction(
        () => chrome.extension.getViews({ type: "popup" }).length === 0,
      );
      if (variant === "a") {
        const previous = await control.evaluate(async () => {
          const [tab] = await chrome.tabs.query({ currentWindow: true, active: true });
          if (!tab?.id) throw new Error("Missing active test tab");
          const target = { tabId: tab.id, frameIds: [0] };
          const { readResources } = await import(chrome.runtime.getURL("probe.js"));
          const opened = Date.now();
          const get = async (attempt: number, stop = false) => {
            const [frame] = await chrome.scripting.executeScript({
              target,
              world: "ISOLATED",
              func: readResources,
              args: [{ session: "race", opened, attempt, stop }],
            });
            return frame;
          };
          const first = await get(2);
          if (!first?.documentId || !first.result || (await get(1))?.result)
            throw new Error("Stale operation");
          await get(4, true);
          if ((await get(3))?.result) throw new Error("Stop failed");
          const next = await get(5);
          if (
            !next?.result ||
            (next.result as { epoch: string }).epoch === (first.result as { epoch: string }).epoch
          )
            throw new Error("Map survived reset");
          return { tabId: tab.id, documentIds: [first.documentId] };
        });
        const other = await context.newPage();
        await other.goto(`${app.origins.O1}/empty`);
        const switched = await control.evaluate(
          async (id) =>
            (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id !== id,
          previous.tabId,
        );
        if (!switched) throw new Error("Did not switch tabs");
        await other.close();
        await page.reload();
        const accepted = await control.evaluate(async (target) => {
          try {
            return (
              (
                await chrome.scripting.executeScript({
                  target,
                  world: "ISOLATED",
                  func: () => true,
                })
              ).length > 0
            );
          } catch {
            return false;
          }
        }, previous);
        if (accepted) throw new Error("Stale document accepted");
        console.log("Stale attempt, Stop, epoch change, second tab and reload passed");
      }
    }
  }
} finally {
  await context.close();
  await app.close();
  rmSync(directory, { recursive: true, force: true });
}
