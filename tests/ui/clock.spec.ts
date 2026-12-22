import { expect } from "@playwright/test";
import { verifyBoundary, verifySteps } from "../clock-boundary";
import { action, scenarioTest as test } from "../scenario-runner";

test("QA-16 exact expiry boundary in HTML", async ({ app }) => verifyBoundary(app));
test("QA-09 boundary controls and reset fit the narrow popup", async ({ app }) => {
  await app.setViewportSize({ width: 320, height: 600 });
  await verifySteps(app);
  expect(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("custom windows reject equal boundaries and preserve milliseconds", async ({ app }) => {
  await action(app, "Simulator").click();
  await app.getByRole("combobox", { name: "Clock", exact: true }).selectOption("custom");
  const end = app.getByLabel("exp (s)", { exact: true });
  await end.fill("5");
  await action(app, "Evaluate").click();
  await expect(app.getByText("Invalid time window", { exact: true })).toBeVisible();
  await expect(app.getByTestId("simulation-outcome")).toHaveCount(0);
  await end.fill("60.5");
  await app.getByLabel("T+ seconds", { exact: true }).fill("60.499");
  await action(app, "Evaluate").click();
  await expect(app.getByTestId("simulation-outcome")).toHaveText("IN_WINDOW");
  await action(app, "At exp").click();
  await expect(app.getByTestId("simulation-outcome")).toHaveText("EXPIRED");
});
