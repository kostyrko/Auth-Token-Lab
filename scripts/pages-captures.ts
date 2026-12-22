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
    build: { outDir: "dist-labs" },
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
      await frame(jwt.locator(".token-value"));
      await expect(permission).toBeInViewport({ ratio: 1 });
      await capture(jwt, "jwt.png");

      const demo = await open("demo");
      const button = (name: string) => demo.getByRole("button", { name, exact: true });
      await button("Session B").click();
      await frame(demo.locator(".token-card").first(), 8);
      for (const apis of ["Web API + Management API", "Reports API"]) {
        await expect(demo.locator(".token-services").filter({ hasText: apis })).toBeInViewport({
          ratio: 1,
        });
      }
      await capture(demo, "sessions.png");

      await button("Simulator").click();
      await button("At exp").click();
      await frame(demo.locator(".sim-now"));
      const outcome = demo.getByTestId("simulation-outcome");
      await expect(outcome).toHaveText("EXPIRED");
      await expect(outcome).toBeInViewport({ ratio: 1 });
      await expect(demo.getByTestId("simulation-verdict")).toHaveText("PASS");
      await capture(demo, "expiry.png");
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}
