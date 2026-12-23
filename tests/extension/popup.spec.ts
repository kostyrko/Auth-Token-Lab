import { realpathSync } from "node:fs";
import { chromium, expect, test } from "@playwright/test";
import manifest from "../../public/manifest.json" with { type: "json" };
import { checkEmptyPopup } from "../popup";

test("opens one local guide on install and loads the MV3 popup offline", async ({ headless }) => {
  const path = realpathSync("dist");
  // An empty userDataDir creates a temporary profile owned by Playwright.
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless,
    viewport: null,
    args: [
      "--screen-info={1440x1100}",
      `--disable-extensions-except=${path}`,
      `--load-extension=${path}`,
    ],
  });

  try {
    // The install worker may already be running, or may suspend before teardown.
    const workers = new Set(context.serviceWorkers().map((worker) => worker.url()));
    context.on("serviceworker", (worker) => workers.add(worker.url()));
    const manager = await context.newPage();
    await manager.goto("chrome://extensions/");
    const item = manager.locator("extensions-item").filter({ hasText: manifest.name });
    await expect(item).toHaveCount(1);
    const id = await item.getAttribute("id");
    expect(id).toMatch(/^[a-p]{32}$/);

    await context.setOffline(true);
    const guideUrl = `chrome-extension://${id}/guide.html`;
    const guides = () => context.pages().filter((page) => page.url() === guideUrl);
    await test.step("find the guide Chrome opened on the fresh profile", async () => {
      // The guide may have opened before launchPersistentContext returned.
      await expect.poll(() => guides().length).toBe(1);
      const [guide] = guides();
      if (!guide) throw new Error("Missing installation guide");
      await expect(guide.locator("h1")).toBeVisible();
    });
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
            const inspect = view?.document.querySelector(".inspect-btn");
            if (!view || !inspect) return null;
            return {
              width: view.innerWidth,
              height: view.innerHeight,
              font: view.getComputedStyle(view.document.body).fontSize,
              actionFont: view.getComputedStyle(inspect).fontSize,
              message: view.document.querySelector("main .empty h2")?.textContent,
            };
          }),
        )
        .toEqual({
          width: 440,
          height: 600,
          font: "15px",
          actionFont: "15px",
          message: "No test sessions",
        });
    });
    await test.step("open the independent 750 px workspace from the toolbar", async () => {
      const opened = context.waitForEvent("page");
      await tab.evaluate(() => {
        const [view] = chrome.extension.getViews({ type: "popup" });
        view?.document.querySelector<HTMLButtonElement>("#separate-window")?.click();
        view?.document.querySelector<HTMLButtonElement>("#continue")?.click();
      });
      const workspace = await opened;
      await expect(workspace.getByText("Manual workspace")).toBeVisible();
      expect(
        await workspace.evaluate(() => [
          location.hash,
          !!window.opener,
          window.outerHeight,
          document.body.clientHeight === window.innerHeight,
        ]),
      ).toEqual(["#workspace", false, 750, true]);
      await expect(workspace.locator("#separate-window")).toBeHidden();
      await expect(workspace.getByRole("button", { name: "Refresh APIs" })).toHaveCount(0);
      await workspace.getByRole("button", { name: "Inspect token" }).click();
      await workspace.getByRole("button", { name: "Try example JWT" }).click();
      await expect(workspace.getByText("reports:download")).toBeVisible();
    });
    expect(guides()).toHaveLength(1);
    for (const url of workers) expect(url).toBe(`chrome-extension://${id}/install.js`);
  } finally {
    await context.close();
  }
});
