import { expect } from "@playwright/test";
import { action, readScenario, scenarioTest as test } from "../scenario-runner";

test("QA-28 and QA-29 simulate a single bounded sequence without requests", async ({ app }) => {
  await action(app, "Add service alias").click();
  await app.getByLabel("Service alias").fill("Web API");
  await action(app, "Save alias").click();
  await action(app, "Assign test token").click();
  await app.getByLabel("Test token", { exact: true }).fill("TEST_A");
  await action(app, "Assign").click();
  await expect(action(app, "Reveal")).toBeVisible();
  const requests: string[] = [];
  app.on("request", (request) => requests.push(request.resourceType()));
  await action(app, "Simulator").click();
  await action(app, "HTTP").click();
  for (const [preset, outcome, events] of [
    ["REFRESH_OK", "REFRESHED", ["HTTP_401", "REFRESH_200", "RETRY_200"]],
    ["DENIED_401", "UNAUTHORIZED", ["HTTP_401"]],
    ["REFRESH_DENIED", "SIGN_IN_REQUIRED", ["HTTP_401", "REFRESH_401"]],
    ["REFRESH_TIMEOUT", "TIMEOUT", ["HTTP_401", "REFRESH_TIMEOUT"]],
  ] as const) {
    await app.getByRole("combobox", { name: "HTTP scenario" }).selectOption(preset);
    await action(app, "Run sequence").click();
    await expect(app.getByTestId("simulation-outcome")).toHaveText(outcome);
    await expect(
      app.getByRole("list", { name: "Simulated HTTP events" }).getByRole("listitem"),
    ).toHaveCount(events.length);
    await action(app, "Preview JSON").click();
    expect(await readScenario(app)).toMatchObject({
      events,
      outcome,
      serverEvidence: "NOT_OBSERVED",
      verdict: "PASS",
    });
  }
  await action(app, "Tokens").click();
  await action(app, "Reveal").click();
  expect(await app.locator(".token-value code").evaluate((n) => n.textContent === "TEST_A")).toBe(
    true,
  );
  await action(app, "Hide").click();
  expect(requests).toEqual([]);
});
