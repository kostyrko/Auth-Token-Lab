import { join } from "node:path";
import { chromium, expect, type Locator, type Page } from "@playwright/test";
import { preview } from "vite";

// Scroll the real popup content, keeping its sticky header and footer in frame.
async function frame(start: Locator, gap = 0) {
  await start.evaluate((node, inset) => {
    node.scrollIntoView({ block: "start" });
    node.closest("main")?.scrollBy(0, -inset);
  }, gap);
}

export async function captureScreens(output: string): Promise<void> {
  const server = await preview({
    configFile: false,
    build: { outDir: "dist" },
    preview: { host: "127.0.0.1", port: 0 },
  });
  try {
    const origin = server.resolvedUrls?.local[0];
    if (!origin) throw new Error("Missing loopback preview URL");
    const popup = new URL("popup.html", origin);
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({
        viewport: { width: 440, height: 600 },
        deviceScaleFactor: 2,
        colorScheme: "dark",
        locale: "en-US",
        timezoneId: "UTC",
        serviceWorkers: "block",
      });
      await context.route("**/*", (route) =>
        new URL(route.request().url()).origin === popup.origin ? route.continue() : route.abort(),
      );
      await context.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", { value: undefined });
      });
      async function open(sample: "example" | "demo") {
        const page = await context.newPage();
        await page.clock.setFixedTime(new Date("2030-01-01T10:00:00Z"));
        await page.goto(`${popup.href}#${sample}`);
        return page;
      }
      async function capture(page: Page, name: string) {
        await page.mouse.move(0, 0);
        await page.screenshot({ path: join(output, name), animations: "disabled" });
      }

      const jwt = await open("example");
      const permission = jwt.getByText("reports:download", { exact: true });
      await expect(permission).toBeVisible();
      await frame(jwt.locator(".token-value"), 10);
      await expect(permission).toBeInViewport({ ratio: 1 });
      await capture(jwt, "jwt.png");

      await jwt.getByRole("button", { name: "Simulate expiry" }).click();
      await jwt.getByRole("button", { name: "At exp", exact: true }).click();
      const summary = jwt.getByTestId("simulation-summary");
      await expect(summary).toContainText("Expired at 30 minutes.");
      await frame(jwt.getByText("Example token · 30 min", { exact: true }), 15);
      await expect(summary).toBeInViewport({ ratio: 1 });
      await expect(jwt.getByTestId("simulation-outcome")).toHaveText("EXPIRED");
      await expect(jwt.getByTestId("simulation-verdict")).toHaveText("UNASSESSED");
      await capture(jwt, "expiry.png");

      const demo = await open("demo");
      await demo.getByRole("button", { name: "Session B", exact: true }).click();
      await frame(demo.locator(".token-card").first(), 8);
      for (const apis of ["Web API + Management API", "Reports API"]) {
        await expect(demo.locator(".token-services").filter({ hasText: apis })).toBeInViewport({
          ratio: 1,
        });
      }
      await capture(demo, "sessions.png");
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}
