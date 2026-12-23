import { realpathSync } from "node:fs";
import { chromium, expect, type Page, test } from "@playwright/test";
import manifest from "../../public/manifest.json" with { type: "json" };
import { startFixtures } from "../fixtures/server";

async function withDemo(
  headless: boolean,
  inspect: (popup: Page, unchanged: () => Promise<void>) => Promise<void>,
) {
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
    await popup.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async () => {
            document.documentElement.dataset.writes = "yes";
          },
        },
      });
    });
    await popup.goto(`chrome-extension://${id}/${manifest.action.default_popup}`);
    const action = (name: string) => popup.getByRole("button", { name, exact: true });
    await action("Demo").click();
    if (await action("Continue").isVisible()) await action("Continue").click();
    await inspect(popup, unchanged);
  } finally {
    await browser.close();
    await lab.close();
  }
}

test("QA-40 · only the Demo metadata changes on Confirm and Restore", async ({ headless }) => {
  await withDemo(headless, async (popup, unchanged) => {
    const action = (name: string) => popup.getByRole("button", { name, exact: true });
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
  });
});

test("clearing Labs history warns about current work and Cancel preserves it", async ({
  headless,
}) => {
  await withDemo(headless, async (popup, unchanged) => {
    const action = (name: string) => popup.getByRole("button", { name, exact: true });
    await action("Generate tests").click();
    await popup.getByLabel("At expiration").check();
    await action("Review selection").click();
    await action("Confirm expectation").click();
    await action("Inject").click();
    await action("Preview").click();
    await action("Confirm").click();
    await action("History").click();
    await action("Clear history").click();
    await expect(popup.getByText("Deletes both comparison snapshots.")).toBeVisible();
    await expect(popup.getByText(/1 selected test and any confirmed expectations/)).toBeVisible();
    await expect(
      popup.getByText(/restore the last Demo change. The change stays in place/),
    ).toBeVisible();
    await action("Cancel").click();
    await action("Generate tests").click();
    await expect(action("Revoke confirmation")).toBeVisible();
    await action("Compare").click();
    await expect(popup.getByText(/qa_session.*Present.*→ Missing/)).toBeVisible();
    await action("Inject").click();
    await expect(action("Restore")).toBeVisible();

    await action("History").click();
    await action("Clear history").click();
    await action("Confirm clear").click();
    await expect(popup.getByText("No events yet")).toBeVisible();
    await action("Generate tests").click();
    await expect(popup.getByLabel("At expiration")).not.toBeChecked();
    await action("Compare").click();
    await expect(action("Capture After")).toBeDisabled();
    await action("Inject").click();
    await expect(action("Restore")).toHaveCount(0);
    await action("Storage").click();
    await expect(action("qa_session / Persistent cookie")).toHaveCount(0);
    await expect(action("qa_session /web Persistent cookie")).toBeVisible();
    await unchanged();
  });
});

test("QA-33 · a changed criterion revokes the previous export", async ({ headless }) => {
  await withDemo(headless, async (popup, unchanged) => {
    const action = (name: string) => popup.getByRole("button", { name, exact: true });
    await action("Generate tests").click();
    await popup.getByLabel("At expiration").check();
    await action("Review selection").click();
    await action("Preview suite").click();
    const stale = await action("Confirm copy").elementHandle();
    await popup.getByLabel("Expected").selectOption({ label: "IN_WINDOW · USER" });
    await expect(action("Confirm copy")).toHaveCount(0);
    await stale?.evaluate((node) => (node as HTMLButtonElement).click());
    await action("Preview suite").click();
    await expect(popup.getByLabel("Suite preview")).toHaveValue(/"source": "USER"/);
    await action("Cancel").click();
    await unchanged();
    expect(await popup.locator("html").getAttribute("data-writes")).toBeNull();
  });
});
