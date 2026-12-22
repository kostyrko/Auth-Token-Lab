import { expect, test } from "@playwright/test";
import { build } from "vite";

let harness: string;
test.beforeAll(async () => {
  const bundle = await build({
    configFile: false,
    logLevel: "silent",
    build: { write: false, lib: { entry: "tests/labs/harness.ts", formats: ["es"] } },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!result || !("output" in result)) throw new Error("Missing experiment harness");
  const entry = result.output.find((file) => file.type === "chunk" && file.isEntry);
  if (entry?.type !== "chunk") throw new Error("Missing experiment entry");
  harness = entry.code;
});
test.beforeEach(async ({ page }) => {
  await page.addScriptTag({ content: harness, type: "module" });
});

test("capture compares the same epoch only and clears both points", async ({ page }) => {
  const take = page.getByRole("button", { name: "Capture After" });
  await expect(take).toBeDisabled();
  await page.getByRole("button", { name: "Capture Before" }).click();
  await take.click();
  await expect(page.getByText("No changes")).toHaveCount(2);
  await page.getByText("Other epoch").click();
  await expect(take).toBeDisabled();
  await page.getByRole("button", { name: "Capture Before" }).click();
  await page.getByText("Clear panels").click();
  await expect(take).toBeDisabled();
});

test("refresh exercise separates observed assignments from TTL and HTTP", async ({ page }) => {
  const output = page.locator("output");
  const policy = page.getByLabel("Expected policy");
  const sample = page.getByLabel("Observation");
  await expect(output).toContainText("UNASSESSED");
  await policy.selectOption({ label: "Shared B" });
  await expect(output).toContainText("INCONCLUSIVE");
  await page.getByLabel("Grace period ended").check();
  await expect(output).toContainText("Assignment · PASS");
  await sample.selectOption({ label: "B / A" });
  await expect(output).toContainText("Management · FAIL");
  await sample.selectOption({ label: "B / missing" });
  await expect(output).toContainText("Assignment · INCONCLUSIVE");
  await policy.selectOption({ label: "Independent" });
  await sample.selectOption({ label: "B / C · Web TTL 45 min" });
  await expect(output).toContainText("Web · PASS · TTL MISMATCH");
  await expect(output).toContainText("Management · PASS · TTL MATCH");
  await expect(output).toContainText("HTTP · Not observed");
});

test("Demo preview lists both APIs, cancels cleanly and consumes Confirm once", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Inject" }).click();
  const preview = page.getByRole("button", { name: "Preview" });
  await preview.click();
  await expect(page.getByText("Affected APIs · Web API, Management API")).toBeVisible();
  await expect(page.getByText("After · Missing")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Revision 0")).toBeVisible();
  await preview.click();
  await page.getByRole("button", { name: "Confirm" }).evaluate((element) => {
    const button = element as HTMLButtonElement;
    button.click();
    button.click();
  });
  await expect(page.getByText("Revision 1")).toBeVisible();
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByText(/qa_session.*Present.*→ Missing/)).toBeVisible();
});

test("revision change, target change and leaving Demo revoke the action", async ({ page }) => {
  await page.getByRole("button", { name: "Inject" }).click();
  const preview = page.getByRole("button", { name: "Preview" });
  const confirm = page.getByRole("button", { name: "Confirm" });
  await preview.click();
  await page.getByRole("button", { name: "External edit" }).click();
  await confirm.click();
  await expect(page.getByText(/Preview expired/)).toBeVisible();
  await expect(page.getByText("Revision 1")).toBeVisible();
  await preview.click();
  await page.getByLabel("Demo target").selectOption({ label: "Session A" });
  await expect(confirm).toHaveCount(0);
  await page.getByRole("combobox", { name: "Change" }).selectOption({ label: "Malformed" });
  await preview.click();
  await expect(page.getByText(/After · Malformed/)).toBeVisible();
  await page.getByRole("button", { name: "Switch to manual" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(preview).toHaveCount(0);
  await expect(page.getByText("Revision 1")).toBeVisible();
});

test("Restore consumes its undo step and Compare records missing → present", async ({ page }) => {
  const action = (name: string) => page.getByRole("button", { name, exact: true });
  await action("Inject").click();
  await action("Preview").click();
  await action("Confirm").click();
  await action("Restore").evaluate((element) => {
    const button = element as HTMLButtonElement;
    button.click();
    button.click();
  });
  await expect(page.getByText("Revision 2")).toBeVisible();
  await expect(action("Restore")).toHaveCount(0);
  await action("Compare").click();
  await expect(page.getByText(/qa_session.*Missing → Present/)).toBeVisible();
});

test("Restore refuses conflicts, and clearing removes undo state", async ({ page }) => {
  const action = (name: string) => page.getByRole("button", { name, exact: true });
  await action("Inject").click();
  await action("Preview").click();
  await action("Confirm").click();
  await action("External edit").click();
  await action("Restore").click();
  await expect(page.getByText("Revision 2")).toBeVisible();
  await expect(page.getByText(/Demo changed/)).toBeVisible();
  await expect(action("Restore")).toHaveCount(0);
  await page.getByLabel("Demo target").selectOption({ label: "Session A" });
  await action("Preview").click();
  await action("Confirm").click();
  await expect(action("Restore")).toBeVisible();
  await action("Clear panels").click();
  await expect(action("Restore")).toHaveCount(0);
});

test("a second change replaces the first undo and leaves the first change in place", async ({
  page,
}) => {
  const action = (name: string) => page.getByRole("button", { name, exact: true });
  await action("Inject").click();
  await action("Preview").click();
  await action("Confirm").click();
  await page.getByLabel("Demo target").selectOption({ label: "Session A" });
  await action("Preview").click();
  await action("Confirm").click();
  await action("Restore").click();
  await expect(action("Restore")).toHaveCount(0);
  await action("Compare").click();
  await expect(page.getByText(/qa_session.*Missing → Missing/)).toBeVisible();
  await expect(page.getByText(/expiry.*→/)).toHaveCount(2);
});

test("select three cases on different pages, preserve order and review a new criterion", async ({
  page,
}) => {
  const action = (name: string) => page.getByRole("button", { name, exact: true });
  await action("Generate tests").click();
  await expect(action("Review selection")).toBeDisabled();
  await action("Next").click();
  await page.getByLabel("Concurrent requests").check();
  await action("Previous").click();
  await page.getByLabel("At expiration").check();
  await action("Next").click();
  await expect(page.getByLabel("Concurrent requests")).toBeChecked();
  await action("Next").click();
  await action("Next").click();
  await page.getByLabel("Shared token").check();
  await expect(page.getByText("3 of 16")).toBeVisible();
  await action("Review selection").click();
  const names = ["1. Concurrent requests", "2. At expiration", "3. Shared token", "Export suite"];
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(names);
  const item = page.locator("section").filter({ hasText: "2. At expiration" });
  await item.getByRole("button", { name: "Confirm expectation" }).click();
  await expect(item.getByText("EXPIRED · FIXTURE · Confirmed")).toBeVisible();
  await item.getByLabel("Expected").selectOption({ label: "IN_WINDOW · USER" });
  await item.getByLabel("Evidence layer").selectOption({ label: "API" });
  await expect(item.getByText(/independent test server/)).toBeVisible();
  await expect(item.getByText("IN_WINDOW · USER · Draft")).toBeVisible();
  await action("Edit selection").click();
  await action("Review selection").click();
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(names);
  await expect(item.getByText("IN_WINDOW · USER · Draft")).toBeVisible();
  await action("Preview suite").click();
  const { cases } = JSON.parse(await page.getByLabel("Suite preview").inputValue());
  expect(cases).toEqual([
    expect.objectContaining({ id: "concurrent", source: "FIXTURE" }),
    expect.objectContaining({
      id: "atExpiry",
      layer: "API",
      expected: "IN_WINDOW",
      source: "USER",
      confirmed: false,
    }),
    expect.objectContaining({ id: "shared", source: "FIXTURE" }),
  ]);
  await action("Edit selection").click();
  await expect(page.getByLabel("Suite preview")).toHaveCount(0);
});

test("preview requires fresh confirmation per format and invalidates on edits or expiry", async ({
  page,
}) => {
  const action = (name: string) => page.getByRole("button", { name, exact: true });
  await action("Generate tests").click();
  await page.getByLabel("At expiration").check();
  await action("Review selection").click();
  await action("Confirm expectation").click();
  await action("Preview suite").click();
  const actual = JSON.parse(await page.getByLabel("Suite preview").inputValue());
  expect(actual.cases).toEqual([
    {
      id: "atExpiry",
      source: "FIXTURE",
      confirmed: true,
      layer: "Client",
      expected: "EXPIRED",
      input: { atSec: 60, nbfSec: 5, expSec: 60 },
    },
  ]);
  const stale = await action("Confirm copy").elementHandle();
  await page.getByLabel("Expected").selectOption({ label: "IN_WINDOW · USER" });
  await stale?.evaluate((node) => (node as HTMLButtonElement).click());
  await expect(page.getByText("Copies 0")).toBeVisible();
  await expect(action("Confirm copy")).toHaveCount(0);
  await action("Preview suite").click();
  await action("Cancel").click();
  await expect(page.getByText("Copies 0")).toBeVisible();
  await action("Preview suite").click();
  await action("External edit").click();
  await action("Confirm copy").click();
  await expect(page.getByText("Copies 0")).toBeVisible();
  await expect(action("Confirm copy")).toHaveCount(0);
  await action("Preview suite").click();
  await page.getByLabel("Format").selectOption({ label: "Markdown" });
  await expect(action("Confirm copy")).toHaveCount(0);
  await action("Preview suite").click();
  await expect(page.getByLabel("Suite preview")).toHaveValue(/Draft · IN_WINDOW · USER/);
  await action("Confirm copy").click();
  await expect(page.getByText("Copies 1")).toBeVisible();
  await expect(action("Confirm copy")).toHaveCount(0);
  await action("Deny copy").click();
  await action("Preview suite").click();
  await action("Confirm copy").click();
  await expect(page.getByText("Clipboard blocked")).toBeVisible();
  await expect(page.getByText("Copies 1")).toBeVisible();
  await page.clock.setFixedTime(new Date(0));
  await action("Preview suite").click();
  await page.clock.setFixedTime(new Date(60_000));
  await action("Confirm copy").click();
  await expect(page.getByText(/Preview expired/)).toBeVisible();
  await expect(page.getByText("Copies 1")).toBeVisible();
});
