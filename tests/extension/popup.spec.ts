import { realpathSync } from "node:fs";
import { chromium, expect, test } from "@playwright/test";
import manifest from "../../public/manifest.json" with { type: "json" };
import { checkEmptyPopup } from "../popup";

test("loads the unpacked MV3 popup offline without a service worker", async ({ headless }) => {
  const path = realpathSync("dist");
  // An empty userDataDir creates a temporary profile owned by Playwright.
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless,
    args: [`--disable-extensions-except=${path}`, `--load-extension=${path}`],
  });

  try {
    const manager = await context.newPage();
    await manager.goto("chrome://extensions/");
    const item = manager.locator("extensions-item").filter({ hasText: manifest.name });
    await expect(item).toHaveCount(1);
    const id = await item.getAttribute("id");
    expect(id).toMatch(/^[a-p]{32}$/);

    await context.setOffline(true);
    const tab = await context.newPage();
    await checkEmptyPopup(tab, `chrome-extension://${id}/${manifest.action.default_popup}`);

    await test.step("check the size Chrome gives the toolbar popup", async () => {
      // An extension page in a normal tab does not exercise Chrome's popup sizing.
      await tab.bringToFront();
      await tab.evaluate(async () => {
        const { id } = await chrome.windows.getCurrent();
        if (id === undefined) throw new Error("Missing test browser window");
        await chrome.windows.update(id, { focused: true });
        await chrome.action.openPopup({ windowId: id });
      });
      await expect
        .poll(() =>
          tab.evaluate(() => {
            const [view] = chrome.extension.getViews({ type: "popup" });
            return {
              width: view?.innerWidth,
              message: view?.document.querySelector("main .empty h2")?.textContent,
            };
          }),
        )
        .toEqual({ width: 440, message: "No test sessions" });
    });
    expect(context.serviceWorkers()).toHaveLength(0);
  } finally {
    await context.close();
  }
});
