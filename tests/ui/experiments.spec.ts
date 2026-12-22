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
