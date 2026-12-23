import { expect, type Page, test } from "@playwright/test";
import { build } from "vite";

let code: string;

test.beforeAll(async () => {
  const bundle = await build({
    configFile: false,
    logLevel: "silent",
    build: { write: false, rolldownOptions: { input: "tests/ui/fixtures/history-panel.ts" } },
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

const click = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

test("keeps earlier attempts, sorts steps within each and filters without changing history", async ({
  page,
}) => {
  await expect(page.getByText("No events yet")).toBeVisible();
  await click(page, "Run example");
  await expect(page.locator("main")).not.toContainText("TEST_MARKER");
  await expect(page.locator("main")).toContainText("9 / 200");
  await expect(page.getByRole("region").first()).toHaveAccessibleName("Attempt 2");
  const second = page.getByRole("region", { name: "Attempt 2", exact: true });
  await expect(second.locator("code")).toHaveText([
    "TIME_EVALUATED",
    "EXPIRED",
    "FAIL",
    "PREVIEWED",
    "COPY_DENIED",
  ]);
  await expect(second).toContainText("Clipboard blocked");
  await expect(second).toContainText("#5 · Logged");
  await expect(second).toContainText("s after start");
  await expect(page.getByRole("region", { name: "Attempt 1", exact: true })).toContainText("PASS");
  const filter = page.getByRole("combobox", { name: "Filter by source" });
  await filter.selectOption("Export");
  await expect(page.locator("code")).toHaveText(["PREVIEWED", "COPY_DENIED"]);
  await filter.selectOption("Demo");
  await expect(page.getByText("No matching events")).toBeVisible();
  await filter.selectOption("");
  await expect(page.getByRole("listitem")).toHaveCount(9);
  await expect(page.getByText("Clears 0")).toBeVisible();
});

test("clears every source only on an explicit and current confirmation", async ({ page }) => {
  await click(page, "Run example");
  await page.getByRole("combobox").selectOption("Manual");
  await click(page, "Clear history");
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByText("ASSIGNED", { exact: true })).toBeVisible();
  await click(page, "Clear history");
  await click(page, "Add event");
  await click(page, "Confirm clear");
  await expect(page.getByText(/History changed/)).toBeVisible();
  await expect(page.getByText("Clears 0")).toBeVisible();
  await click(page, "Clear history");
  await click(page, "Confirm clear");
  await expect(page.getByText("Clears 1")).toBeVisible();
  await expect(page.getByText("No events yet")).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveValue("");
  await expect(page.getByRole("listitem")).toHaveCount(0);
});

test("stops at capacity, keeps the oldest entry and resets on session close", async ({ page }) => {
  await click(page, "Run example");
  await click(page, "Fill history");
  await expect(page.getByText(/History full/)).toBeVisible();
  await click(page, "Add event");
  await expect(page.getByRole("listitem")).toHaveCount(200);
  await expect(page.getByText("ASSIGNED", { exact: true })).toBeVisible();
  await click(page, "Clear history");
  await click(page, "Close session");
  await expect(page.getByText("No events yet")).toBeVisible();
  await expect(page.getByText(/History full/)).toBeHidden();
  await expect(page.getByText("Clear all history?")).toHaveCount(0);
  await expect(page.getByText("Clears 0")).toBeVisible();
});
