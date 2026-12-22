import { expect, test } from "@playwright/test";
import { build } from "vite";

let code: string;

test.beforeAll(async () => {
  const bundle = await build({
    configFile: false,
    logLevel: "silent",
    build: { write: false, rolldownOptions: { input: "tests/ui/fixtures/token-panel.ts" } },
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

test("rejects line breaks before normalization, and cancel clears the draft", async ({ page }) => {
  const add = page.getByRole("button", { name: "Add token" });
  await add.click();
  const field = page.getByLabel("Test token", { exact: true });
  await expect(field).toHaveAttribute("type", "password");
  await expect(field).toHaveAttribute("autocomplete", "off");
  await expect(field).toHaveAttribute("spellcheck", "false");
  await expect(page.getByRole("button", { name: "Paste sample" })).toHaveCount(0);
  await field.fill("TEST_A");
  await field.evaluate((input) => {
    const data = new DataTransfer();
    data.setData("text/plain", "TEST_A\r\nTEST_B");
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true }));
  });
  await expect(page.getByRole("alert")).toHaveText("INVALID_CHARACTERS");
  expect((await field.inputValue()).length).toBe(0);
  await field.fill("TEST_A");
  await field.press("Escape");
  await add.click();
  expect((await field.inputValue()).length).toBe(0);
});

test("requires explicit services and keeps an accepted value out of HTML", async ({ page }) => {
  await page.getByRole("button", { name: "Add token" }).click();
  const field = page.getByLabel("Test token", { exact: true });
  const assign = page.getByRole("button", { name: "Assign", exact: true });
  await field.fill("TEST_A");
  await assign.click();
  await expect(page.getByRole("alert")).toHaveText("SELECT_SERVICE");
  await page.getByLabel("Web API").check();
  await page.getByLabel("Management API").check();
  await field.fill("Bearer Bearer TEST_A");
  await assign.click();
  await expect(page.getByRole("alert")).toHaveText("MULTIPLE_PREFIXES");
  expect((await field.inputValue()).length).toBe(0);
  await field.fill("Bearer TEST_A");
  await assign.click();
  await expect(page.getByText("Web API + Management API", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.body.outerHTML.includes("TEST_A"))).toBe(false);
  await page.getByRole("button", { name: "Clear session" }).click();
  await expect(page.getByText("Web API + Management API", { exact: true })).toHaveCount(0);
});
