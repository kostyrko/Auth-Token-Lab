import { expect, type Page } from "@playwright/test";
import at59 from "./contracts/examples/at-59.json" with { type: "json" };
import at60 from "./contracts/examples/at-60.json" with { type: "json" };
import mismatch from "./contracts/examples/mismatch.json" with { type: "json" };
import missing from "./contracts/examples/missing-exp.json" with { type: "json" };
import { action, readScenario } from "./scenario-runner";

export async function verifyBoundary(page: Page) {
  await action(page, "Simulator").click();
  await action(page, "exp − 1s").click();
  await expect(page.getByTestId("simulation-outcome")).toHaveText("IN_WINDOW");
  await action(page, "Preview JSON").click();
  expect(await readScenario(page)).toEqual(at59);
  await action(page, "At exp").click();
  // This exact assertion must fail on the strict-boundary mutant.
  expect(await page.getByTestId("simulation-outcome").textContent(), "QA16_AT_60").toBe("EXPIRED");
  expect(await readScenario(page)).toEqual(at60);
  await expect(page.getByText("Server response not observed", { exact: true })).toBeVisible();

  await page.getByRole("combobox", { name: "Clock", exact: true }).selectOption("missing");
  await expect(action(page, "At exp")).toHaveCount(0);
  await page.getByLabel("T+ seconds", { exact: true }).fill("59");
  await action(page, "Evaluate").click();
  await expect(page.getByTestId("simulation-outcome")).toHaveText("UNKNOWN");
  await action(page, "Preview JSON").click();
  expect(await readScenario(page)).toEqual(missing);

  await page.getByRole("combobox", { name: "Clock", exact: true }).selectOption("fixture");
  await page.getByLabel("T+ seconds", { exact: true }).fill("60");
  await page
    .getByRole("combobox", { name: "Expected outcome", exact: true })
    .selectOption("IN_WINDOW");
  await expect(page.getByTestId("simulation-summary")).toHaveCount(0);
  await action(page, "Evaluate").click();
  await action(page, "Preview JSON").click();
  // The documented mismatch has a fixture requirement. This one came from a user.
  expect(await readScenario(page)).toEqual({
    ...mismatch,
    scenario: { ...mismatch.scenario, expectedSource: "USER" },
  });
  await expect(page.getByTestId("simulation-verdict")).toHaveText("FAIL");
}

export async function verifySteps(page: Page) {
  await action(page, "Simulator").click();
  for (const [name, seconds, outcome] of [
    ["Evaluate", "0", "NOT_YET"],
    ["nbf − 1s", "4", "NOT_YET"],
    ["At nbf", "5", "IN_WINDOW"],
    ["nbf + 1s", "6", "IN_WINDOW"],
    ["exp − 1s", "59", "IN_WINDOW"],
    ["At exp", "60", "EXPIRED"],
    ["exp + 1s", "61", "EXPIRED"],
  ] as const) {
    await action(page, name).click();
    await expect(page.getByLabel("T+ seconds", { exact: true })).toHaveValue(seconds);
    await expect(page.getByTestId("simulation-outcome")).toHaveText(outcome);
  }
  await page.getByRole("combobox", { name: "Expected outcome", exact: true }).selectOption("");
  await expect(page.getByTestId("simulation-summary")).toHaveCount(0);
  await action(page, "Reset").click();
  await expect(page.getByLabel("T+ seconds", { exact: true })).toHaveValue("0");
  await expect(page.getByTestId("simulation-summary")).toHaveCount(0);
  await action(page, "Evaluate").click();
  await expect(page.getByTestId("simulation-verdict")).toHaveText("UNASSESSED");
  await expect(page.getByText("Simulation · Attempt 8", { exact: true })).toBeVisible();
}
