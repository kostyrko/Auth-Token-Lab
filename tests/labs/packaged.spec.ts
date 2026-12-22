import { realpathSync } from "node:fs";
import { chromium, expect, test } from "@playwright/test";
import manifest from "../../public/manifest.json" with { type: "json" };
import { startFixtures } from "../fixtures/server";

test("QA-40 · only the Demo metadata changes on Confirm and Restore", async ({ headless }) => {
  const path = realpathSync(process.env.ATL_LAB_DIST ?? "dist");
  const browser = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless,
    args: [`--disable-extensions-except=${path}`, `--load-extension=${path}`],
  });
  const calls: number[] = [];
  const lab = await startFixtures(({ step }) => calls.push(step));
  try {
    const manager = await browser.newPage();
    await manager.goto("chrome://extensions/");
    const item = manager.locator("extensions-item").filter({ hasText: manifest.name });
    const id = await item.getAttribute("id");
    expect(id).toMatch(/^[a-p]{32}$/);
    const tabs = [await browser.newPage(), await browser.newPage()];
    for (const tab of tabs) {
      await tab.goto(`${lab.origins.O1}/empty`);
      await expect(tab.getByRole("status")).toHaveText("Ready");
    }
    const unchanged = async () => {
      for (const tab of tabs) {
        expect(
          await tab.evaluate(() => ({
            local: localStorage.length,
            session: sessionStorage.length,
            resources: performance.getEntriesByType("resource").length,
          })),
        ).toEqual({ local: 0, session: 0, resources: 0 });
        await expect(tab.getByRole("status")).toHaveText("Ready");
      }
      expect((await browser.cookies()).length).toBe(0);
      expect(calls).toEqual([]);
    };
    const popup = await browser.newPage();
    await popup.goto(`chrome-extension://${id}/${manifest.action.default_popup}`);
    const action = (name: string) => popup.getByRole("button", { name, exact: true });
    await action("Demo").click();
    if (await action("Continue").isVisible()) await action("Continue").click();
    await action("Inject").click();
    await action("Preview").click();
    await action("Cancel").click();
    await expect(action("Restore")).toHaveCount(0);
    await unchanged();
    await action("Preview").click();
    await action("Confirm").click();
    await action("Compare").click();
    await expect(popup.getByText(/qa_session.*Present.*→ Missing/)).toBeVisible();
    await unchanged();
    await action("Inject").click();
    await action("Restore").click();
    await expect(action("Restore")).toHaveCount(0);
    await action("Compare").click();
    await expect(popup.getByText(/qa_session.*Missing → Present/)).toBeVisible();
    await unchanged();
  } finally {
    await browser.close();
    await lab.close();
  }
});
