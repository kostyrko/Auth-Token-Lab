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

    const separate = page.getByRole("button", { name: "Separate window", exact: true });
    await separate.click();
    const confirm = page.getByRole("dialog", { name: "Open a separate window?" });
    await expect(confirm).toHaveAccessibleDescription(
      /stays open when you switch tabs.*starts empty.*won’t transfer/,
    );
    await expect(confirm.getByRole("button", { name: "Open window" })).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(separate).toBeFocused();

    await page.setViewportSize({ width: 320, height: 600 });
    const dimensions = await page.locator("body").evaluate((body) => ({
      width: body.scrollWidth,
      height: body.scrollHeight,
    }));
    expect(dimensions.width).toBeLessThanOrEqual(320);
    expect(dimensions.height).toBeLessThanOrEqual(600);
    await page.getByRole("button", { name: "Demo", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Demo", exact: true })).toBeFocused();
    await page.keyboard.press("Space");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Demo · orion.example.test")).toBeVisible();
    await expect(page.getByText("Web API", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Exit Demo" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Web API", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByLabel("Theme").selectOption("Dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });
}
