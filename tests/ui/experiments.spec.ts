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
