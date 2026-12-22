import { expect, type Page, test } from "@playwright/test";
import { build } from "vite";

let code: string;

test.beforeAll(async () => {
  const bundle = await build({
    configFile: false,
    logLevel: "silent",
    build: { write: false, rolldownOptions: { input: "tests/ui/fixtures/storage-panel.ts" } },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!result || !("output" in result)) throw new Error("Missing test bundle");
  const entry = result.output.find((item) => item.type === "chunk" && item.isEntry);
  if (entry?.type !== "chunk") throw new Error("Missing test entry");
  code = entry.code;
});

test.beforeEach(async ({ page }) => {
  await page.setContent("<!doctype html><body></body>");
  await page.addScriptTag({ type: "module", content: code });
});

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const openRoot = async (page: Page) => button(page, "qa_session / Persistent cookie").click();

test("current-tab mode only requests the Demo confirmation", async ({ page }) => {
  await expect(page.getByText("Demo data only")).toBeVisible();
  await button(page, "Switch to Demo").click();
  await expect(page.getByText("Demo confirmation requested")).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("orion.example.test");
});

test("filters by key, distinguishes scopes and walks all stores with the keyboard", async ({
  page,
}) => {
  await button(page, "Confirm Demo").click();
  await expect(page.getByText("Demo data only")).toBeVisible();
  const search = page.getByRole("searchbox");
  await search.fill("unknown");
  await expect(page.getByText("No matching keys")).toBeVisible();
  await search.fill("QA_SESSION");
  await expect(button(page, /qa_session/)).toHaveCount(2);
  await button(page, "qa_session /web Persistent cookie").click();
  await expect(page.getByText("/web", { exact: true })).toBeVisible();
  await expect(page.getByText("Unknown", { exact: true })).toBeVisible();
  await expect(page.getByText("Linked session A")).toHaveCount(0);
  await button(page, "Back to list").click();
  await expect(search).toHaveValue("QA_SESSION");
  await search.fill("");
  await button(page, /csrf_hint/).click();
  await expect(page.getByText("End of session")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("UTC");
  await expect(page.locator("main")).toContainText("SameSite");
  await expect(page.locator("main")).toContainText("HttpOnly");
  await page.getByRole("tab", { name: "Cookies" }).press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Local" })).toBeFocused();
  await button(page, /reports_access/).click();
  await expect(page.getByText("Origin", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Session" }).click();
  await button(page, /web_access/).click();
  await expect(page.getByText("Tab and origin", { exact: true })).toBeVisible();
  await expect(page.getByText("HttpOnly")).toHaveCount(0);
});

test("compares only linked fixtures and leaves the date unchanged after an omission preview", async ({
  page,
}) => {
  await button(page, "Confirm Demo").click();
  await openRoot(page);
  await expect(page.getByText("Linked session A")).toBeVisible();
  await expect(page.locator("main")).toContainText("10:20:00 UTC");
  await expect(page.locator("main")).toContainText("10:30:00 UTC");
  const comparison = page.getByRole("status");
  await expect(comparison).toContainText("earlier · −600 s");
  await page.getByRole("checkbox").check();
  await expect(comparison).toContainText("inconclusive");
  await button(page, "Back to list").click();
  await openRoot(page);
  await expect(comparison).toContainText("earlier · −600 s");
  await button(page, "Replace sample").click();
  await openRoot(page);
  await expect(comparison).toContainText("inconclusive");
  await expect(page.getByText("Demo session A unavailable")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("1970");
});

test("handles a missing expiry and a missing root cookie independently", async ({ page }) => {
  await button(page, "Confirm Demo").click();
  await button(page, "Remove date").click();
  await openRoot(page);
  await expect(page.getByRole("status")).toContainText("inconclusive");
  await button(page, "Remove root cookie").click();
  await expect(button(page, /qa_session/)).toHaveCount(1);
  await expect(button(page, "qa_session /web Persistent cookie")).toBeVisible();
});
