import { expect, type Page } from "@playwright/test";
import { action, scenarioTest as test } from "../scenario-runner";

const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString("base64url");
const header = encode({ typ: "JWT", alg: "RS256" });
const body = encode({
  iss: "https://issuer.example.test/hidden-path",
  aud: "web-sample",
  sub: "hidden-user",
  permissions: ["qa:read"],
  roles: ["auditor"],
  scope: "reports.list orders.list",
  iat: 0,
  nbf: 5,
  exp: 60,
});
const sample = `${header}.${body}.sample`;

async function absent(app: Page) {
  const page = await app.content();
  expect(
    [
      sample,
      "qa:read",
      "auditor",
      "orders.list",
      "hidden-user",
      "web-sample",
      "issuer.example.test",
    ].some((item) => page.includes(item)),
  ).toBe(false);
}

test("inspect without an API, hide on blur and export only simulation data", async ({ app }) => {
  await action(app, "Help").press("Enter");
  await expect(app.getByRole("dialog")).toContainText("Read a token");
  await app.keyboard.press("Escape");
  await expect(action(app, "Help")).toBeFocused();
  await action(app, "Inspect token").click();
  const field = app.getByLabel("Test token", { exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("type", "password");
  await field.fill(`Bearer ${sample}`);
  await field.press("Enter");
  await expect(action(app, "Simulate expiry")).toBeInViewport({ ratio: 1 });
  await expect(action(app, "Copy token")).toHaveAccessibleDescription(/field adds Bearer/);
  await expect(app.getByText(/field adds Bearer/)).toBeVisible();
  const claims = app.locator(".access-claims");
  for (const value of [
    "Unverified JWT",
    "qa:read",
    "auditor",
    "orders.list",
    "web-sample",
    "https://issuer.example.test",
    "RS256",
  ])
    await expect(claims).toContainText(value);
  const masked = await app.content();
  expect([sample, "hidden-user", "hidden-path"].some((item) => masked.includes(item))).toBe(false);
  await action(app, "Reveal").click();
  expect((await app.locator(".token-value code").innerText()) === sample).toBe(true);
  await app.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
  });
  await expect(action(app, "Reveal")).toBeVisible();
  await absent(app);
  await app.getByText("Issued, usable and expiry times", { exact: true }).click();
  for (const label of ["Issued at (iat)", "Usable from (nbf)", "Expires at (exp)"])
    await expect(app.getByText(label, { exact: true })).toBeVisible();
  await action(app, "Simulate expiry").click();
  await expect(app.getByText(/Test start .*Token issued/)).toBeVisible();
  await action(app, "At exp").click();
  await expect(app.getByTestId("simulation-outcome")).toHaveText("EXPIRED");
  await action(app, "Export").click();
  await action(app, "Preview JSON").click();
  await expect(app.getByTestId("export-preview")).toContainText("EXPIRED");
  await absent(app);
  await action(app, "History").click();
  await expect(app.getByText("Reveal token")).toBeVisible();
  await absent(app);
  await action(app, "Tokens").click();
  await expect(app.getByText("No test sessions")).toBeVisible();
  await action(app, "Inspect token").click();
  await expect(field).toHaveValue("");
});

test("permissions on an assigned sample are opt-in and discarded on collapse or navigation", async ({
  app,
}) => {
  await action(app, "Add service alias").click();
  await app.getByLabel("Service alias").fill("Sample API");
  await action(app, "Save alias").click();
  await action(app, "Assign test token").click();
  await app.getByLabel("Test token", { exact: true }).fill(sample);
  await action(app, "Assign").click();
  const summary = app.getByText("Permissions & metadata", { exact: true });
  await expect(summary).toBeVisible();
  await absent(app);
  await summary.press("Enter");
  await expect(app.getByText("qa:read")).toBeVisible();
  await summary.press("Space");
  await expect(app.locator(".access-claims")).toHaveCount(0);
  await absent(app);
  await summary.click();
  await expect(app.getByText("qa:read")).toBeVisible();
  await action(app, "History").click();
  await absent(app);
  await action(app, "Tokens").click();
  await expect(summary).toBeVisible();
  await absent(app);
});

test("explain opaque and encrypted samples and allow revealing a Demo value", async ({ app }) => {
  await action(app, "Inspect token").click();
  await action(app, "Inspect").click();
  await expect(app.getByRole("alert")).toHaveText("Paste a test token first.");
  for (const [sample, message] of [
    ["TEST_QA", "no readable JWT payload"],
    ["a.b.c.d.e", "cannot read its claims or decrypt it"],
  ] as const) {
    await app.getByLabel("Test token", { exact: true }).fill(sample);
    await action(app, "Inspect").click();
    await expect(app.getByText(message, { exact: false })).toBeVisible();
    await expect(app.locator(".access")).toHaveCount(0);
    await action(app, "Inspect another").click();
  }
  await app.keyboard.press("Escape");
  await expect(action(app, "Inspect token")).toBeFocused();
  await action(app, "Demo").click();
  await action(app, "Continue").click();
  await action(app, "Reveal").click();
  expect((await app.locator(".token-value code").innerText()) === "TEST_A").toBe(true);
  await action(app, "Hide").click();
  expect((await app.content()).includes("TEST_A")).toBe(false);
  await action(app, "History").click();
  await expect(app.getByText("Reveal token")).toBeVisible();
});
