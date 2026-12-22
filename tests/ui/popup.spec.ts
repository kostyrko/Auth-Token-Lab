import { expect, test } from "@playwright/test";
import { type PreviewServer, preview } from "vite";
import { checkEmptyPopup } from "../popup";

let server: PreviewServer;

test.beforeAll(async () => {
  server = await preview({
    configFile: false,
    preview: { host: "127.0.0.1", port: 0 },
  });
});

test.afterAll(async () => {
  await server?.close();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`renders the empty HTML view in ${colorScheme} mode`, async ({ page }) => {
    const origin = server.resolvedUrls?.local[0];
    if (!origin) throw new Error("Missing local preview URL");
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 440, height: 600 });
    await checkEmptyPopup(page, new URL("popup.html", origin).href);

    await page.setViewportSize({ width: 320, height: 600 });
    const dimensions = await page.locator("body").evaluate((body) => ({
      width: body.scrollWidth,
      height: body.scrollHeight,
    }));
    expect(dimensions.width).toBeLessThanOrEqual(320);
    expect(dimensions.height).toBeLessThanOrEqual(600);
  });
}
