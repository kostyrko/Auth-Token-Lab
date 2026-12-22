import { expect, type Page } from "@playwright/test";
import packageInfo from "../package.json" with { type: "json" };

export async function checkEmptyPopup(page: Page, url: string) {
  const issues: string[] = [];
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") issues.push(message.text());
  });
  page.on("requestfailed", (request) => issues.push(`Failed to load ${request.url()}`));
  page.on("request", (request) => {
    if (!request.url().startsWith(new URL("./", url).href)) {
      issues.push(`Unexpected request to ${request.url()}`);
    }
  });
  page.on("websocket", (socket) => issues.push(`Unexpected socket ${socket.url()}`));

  await page.goto(url);

  await expect(page.getByRole("heading", { name: "Auth Token Lab", level: 1 })).toBeVisible();
  await expect(page.getByRole("main").getByText("No test sessions", { exact: true })).toBeVisible();
  await expect(page.getByText(`v${packageInfo.version}`, { exact: true })).toBeVisible();
  await expect(page.locator("button, input, select, textarea, a[href], [role=button]")).toHaveCount(
    0,
  );
  await expect(page.locator("header img")).toHaveJSProperty("naturalWidth", 128);
  await expect(page.locator("header")).toHaveCSS("display", "flex");
  await expect(page.locator("script:not([src]), style, [style]")).toHaveCount(0);
  expect(issues).toEqual([]);
}
