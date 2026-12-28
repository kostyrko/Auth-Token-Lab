import { realpathSync } from "node:fs";
import { type BrowserContext, test as base, chromium, expect, type Page } from "@playwright/test";
import { preview } from "vite";
import manifest from "../public/manifest.json" with { type: "json" };

// The same checks exercise the built page over loopback and an offline MV3 tab.
export const scenarioTest = base.extend<{ app: Page }>({
  app: async ({ headless }, use, info) => {
    if (info.project.name === "extension") {
      const path = realpathSync("dist");
      const context = await chromium.launchPersistentContext("", {
        channel: "chromium",
        headless,
        args: [`--disable-extensions-except=${path}`, `--load-extension=${path}`],
      });
      try {
        const tab = await context.newPage();
        await tab.goto("chrome://extensions/");
        const item = tab.locator("extensions-item").filter({ hasText: manifest.name });
        await expect(item).toHaveCount(1);
        const id = await item.getAttribute("id");
        expect(id).toMatch(/^[a-p]{32}$/);
        await context.setOffline(true);
        await tab.goto(`chrome-extension://${id}/${manifest.action.default_popup}`);
        await guideOpened(context);
        await tab.bringToFront();
        await use(tab);
      } finally {
        await context.close();
      }
      return;
    }
    const server = await preview({ configFile: false, preview: { host: "127.0.0.1", port: 0 } });
    try {
      const origin = server.resolvedUrls?.local[0];
      if (!origin) throw new Error("Missing test origin");
      const browser = await chromium.launch({ headless });
      try {
        const tab = await browser.newPage({ viewport: { width: 440, height: 600 } });
        await tab.goto(new URL("popup.html", origin).href);
        await use(tab);
      } finally {
        await browser.close();
      }
    } finally {
      await server.close();
    }
  },
});

/** Installing opens the guide once. If it opens late, it takes focus from the QA tab. */
export const guideOpened = (context: BrowserContext) =>
  expect.poll(() => context.pages().some((page) => page.url().endsWith("/guide.html"))).toBe(true);

export function action(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}
/** The on/off switch for token reading above the tabs. */
export const powerSwitch = (page: Page) => page.getByRole("switch", { name: "Token reading" });
export async function readScenario(page: Page) {
  return JSON.parse(await page.getByTestId("simulation-json").innerText());
}
