import { expect } from "@playwright/test";
import { action, readScenario, scenarioTest as test } from "../scenario-runner";

test("the test clock explains the start, offsets and both boundaries", async ({ app }) => {
  await app.setViewportSize({ width: 320, height: 550 });
  await action(app, "Demo").click();
  await action(app, "Continue").click();
  await action(app, "Simulate").click();
  await expect(app.getByText("Test start (T0) · Token issued (iat)")).toBeVisible();
  await expect(app.getByLabel("T+ seconds", { exact: true })).toHaveAccessibleDescription(
    /60 seconds after the test starts/,
  );
  await expect(action(app, "At nbf")).toHaveAccessibleDescription("Window opens (nbf) · T+0 s");
  await expect(action(app, "At exp")).toHaveAccessibleDescription("Token expires (exp) · T+1800 s");
  await app.getByText("What do iat, nbf and exp mean?").press("Enter");
  await expect(app.getByText(/At T\+60 the token has expired/)).toBeVisible();
  await expect(app.getByText(/The original token and its expiry stay unchanged/)).toBeVisible();
  expect(await app.locator("main").evaluate((main) => main.scrollWidth <= main.clientWidth)).toBe(
    true,
  );
  await action(app, "At exp").click();
  await action(app, "Preview JSON").click();
  expect((await readScenario(app)).scenario.input).toEqual({
    nbfSec: 0,
    expSec: 1800,
    atSec: 1800,
  });
  await app.getByRole("combobox", { name: "Clock", exact: true }).selectOption("missing");
  await expect(app.getByText("No expiry (exp) provided")).toBeVisible();
  await expect(action(app, "At exp")).toHaveCount(0);
});

test("a missing issue time uses the actual test start instead of claiming issuance", async ({
  app,
}) => {
  await app.clock.setFixedTime(new Date(10_000));
  for (const [claims, source] of [
    [{ nbf: 5, exp: 60 }, "Window opens (nbf)"],
    [{ exp: 5 }, "Token expires (exp)"],
    [{ exp: 60 }, "When you started this simulation"],
  ] as const) {
    await action(app, "Tokens").click();
    await action(app, "Add service alias").click();
    await app.getByLabel("Service alias", { exact: true }).fill(source);
    await action(app, "Save alias").click();
    await action(app, "Assign test token").click();
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    await app.getByLabel("Test token", { exact: true }).fill(`a.${payload}.c`);
    await action(app, "Assign").click();
    await action(app, "Simulate").click();
    await expect(app.getByText(`Test start (T0) · ${source}`, { exact: true })).toBeVisible();
  }
});

test("Storage explains the sample data and the effect of confirming the switch", async ({
  app,
}) => {
  await action(app, "Storage").click();
  const activate = action(app, "Switch to Demo");
  await expect(app.getByText(/Explore sample cookies/)).toBeVisible();
  await expect(app.getByText(/never reads or changes this site/)).toBeVisible();
  await expect(activate).toHaveAccessibleDescription(/confirm.*tokens, assignments and history/);
  await activate.click();
  await action(app, "Cancel").click();
  await expect(activate).toBeVisible();
  await expect(app.getByRole("tablist")).toHaveCount(0);
  await activate.click();
  await action(app, "Continue").click();
  await expect(app.getByText("Demo data only")).toBeVisible();
  await expect(app.getByRole("tab", { name: "Cookies" })).toBeVisible();
  await expect(activate).toHaveCount(0);
});
