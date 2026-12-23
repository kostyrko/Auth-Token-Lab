import { expect } from "@playwright/test";
import { verifyBoundary, verifySteps } from "../clock-boundary";
import { action, scenarioTest as test } from "../scenario-runner";

for (const [width, height] of [
  [440, 600],
  [320, 480],
] as const) {
  test(`simulator keeps the answer and focused action together at ${width} × ${height}`, async ({
    app,
  }) => {
    await app.setViewportSize({ width, height });
    if (width === 320) {
      await app.addStyleTag({
        content: ":root {font-size:17px} button,input,select{font-size:16px}",
      });
    }
    await action(app, "Simulator").click();
    const answer = app.getByTestId("simulation-summary");
    for (const [name, text] of [
      ["At exp", "Expired at 60 seconds. This matches the example."],
      ["exp − 1s", "Within the token’s time window at 59 seconds."],
      ["Evaluate", "Within the token’s time window at 59 seconds."],
      ["At nbf", "Within the token’s time window at 5 seconds."],
      ["Run sequence", "Refresh timed out after a 401. No retry. This matches the example."],
    ] as const) {
      if (name === "Run sequence") {
        await action(app, "HTTP").click();
        await app.getByLabel("HTTP scenario").selectOption("REFRESH_TIMEOUT");
      }
      const control = action(app, name);
      if (name === "exp − 1s" || name === "Evaluate") await control.press("Enter");
      else await control.click();
      await expect(answer).toContainText(text);
      await expect(answer).toHaveAttribute("role", "status");
      await expect(answer).toBeInViewport({ ratio: 1 });
      await expect(control).toBeFocused();
      await expect(control).toBeInViewport({ ratio: 1 });
    }
  });
}

test("the inspected example and the HTTP draft survive a round trip", async ({ app }) => {
  await action(app, "Inspect token").click();
  await action(app, "Try example JWT").click();
  await action(app, "Simulate expiry").click();
  await action(app, "At exp").click();
  const answer = app.getByTestId("simulation-summary");
  await expect(answer).toContainText("Expired at 30 minutes. No expected result was set.");
  const expected = app.getByLabel("Expected outcome");
  await expected.selectOption("EXPIRED");
  await action(app, "HTTP").click();
  await app.getByLabel("HTTP scenario").selectOption("REFRESH_DENIED");
  await expected.selectOption("REFRESHED");
  await action(app, "Time").click();
  await expect(app.getByText("Example token · 30 min")).toBeVisible();
  await expect(app.getByText("1 target", { exact: true })).toBeVisible();
  await expect(app.getByLabel("T+ seconds")).toHaveValue("1800");
  await expect(expected).toHaveValue("EXPIRED");
  await action(app, "At exp").click();
  await expect(answer).toContainText("Expired at 30 minutes. This matches your expectation.");
  await action(app, "HTTP").click();
  await expect(app.getByLabel("HTTP scenario")).toHaveValue("REFRESH_DENIED");
  await expect(expected).toHaveValue("REFRESHED");
  await expect(answer).toHaveCount(0);
  await action(app, "History").click();
  await app.getByLabel("Filter by source").selectOption("Simulation");
  await expect(app.getByRole("region")).toHaveCount(2);
  await expect(app.locator(".attempt-summary").first()).toContainText("Expired at 30 minutes.");
});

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
  const error = app.getByRole("alert");
  await expect(error).toHaveText("Expiry is at 5 s. Choose an expiry later than the start at 5 s.");
  await expect(end).toHaveAttribute("aria-invalid", "true");
  await end.fill("4");
  await expect(error).toHaveText("Expiry is at 4 s. Choose an expiry later than the start at 5 s.");
  await expect(app.getByTestId("simulation-outcome")).toHaveCount(0);
  await end.fill("60.5");
  await expect(error).toBeHidden();
  await expect(end).not.toHaveAttribute("aria-invalid");
  await app.getByLabel("T+ seconds", { exact: true }).fill("60.499");
  await action(app, "Evaluate").click();
  await expect(app.getByTestId("simulation-outcome")).toHaveText("IN_WINDOW");
  await action(app, "At exp").click();
  await expect(app.getByTestId("simulation-outcome")).toHaveText("EXPIRED");
});
