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

test("the full manual JWT is opt-in text and leaves no claims in history or export", async ({
  app,
}) => {
  const head = { alg: "RS256", typ: "JWT", kid: "header-only" };
  const data = {
    iat: 0,
    exp: 60,
    iss: "https://issuer.example.test/hidden-path?key=test",
    email: "private@example.test",
    custom: { nested: [true, null, 2, "zażółć", {}, [], "<img src=x>", 'quotes "[],:{}"'] },
    direction: "qa\u202euser",
  };
  const token = `${encode(head)}.${encode(data)}.SIGNATURE_MARKER`;
  const show = action(app, "Show full JWT");
  const pre = app.locator(".full-claims pre");
  const absent = async () => {
    const text = await app.content();
    expect(
      [token, "SIGNATURE_MARKER", data.email, "hidden-path", head.kid].some((s) =>
        text.includes(s),
      ),
    ).toBe(false);
  };
  await app.clock.install();
  await app.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          document.body.dataset.written = "yes";
        },
      },
    });
  });
  await action(app, "Inspect token").click();
  await action(app, "Try example JWT").click();
  await expect(app.locator(".access-claims")).toBeVisible();
  await expect(show).toHaveCount(0);
  await action(app, "Inspect another").click();
  const field = app.getByLabel("Test token", { exact: true });
  await field.fill(`Bearer ${token}`);
  await action(app, "Inspect").click();
  await expect(show).toHaveAccessibleDescription(/personal data.*30 seconds/);
  await absent();
  await show.press("Enter");
  await expect(action(app, "Hide full JWT")).toHaveAttribute("aria-expanded", "true");
  await expect(app.getByRole("heading", { name: "JWT header" })).toBeVisible();
  await expect(app.getByRole("heading", { name: "JWT payload" })).toBeVisible();
  await expect(app.locator(".full-claims a, .full-claims img")).toHaveCount(0);
  await expect(app.locator(".token-value code")).toHaveText("••••••••");
  expect((await app.content()).includes("SIGNATURE_MARKER")).toBe(false);
  expect(JSON.parse(await pre.first().innerText())).toEqual(head);
  expect(JSON.parse(await pre.last().innerText())).toEqual(data);
  expect((await pre.last().innerText()).includes("\u202e")).toBe(false);
  const detached = await pre.last().elementHandle();
  await pre.last().focus();
  await app.clock.fastForward(30_000);
  await expect(show).toBeFocused();
  await expect(pre).toHaveCount(0);
  expect(await detached.evaluate((node) => !node.isConnected && !node.textContent)).toBe(true);
  await absent();

  await show.click();
  await action(app, "Hide full JWT").click();
  await absent();
  await show.click();
  await app.evaluate(() => window.dispatchEvent(new Event("blur")));
  await absent();
  await app.getByText("Permissions & metadata", { exact: true }).click();
  await show.click();
  await action(app, "Simulate expiry").click();
  await action(app, "At exp").click();
  await action(app, "Export").click();
  await action(app, "Preview JSON").click();
  await absent();
  await action(app, "History").click();
  await absent();
  await expect(app.locator("body")).not.toHaveAttribute("data-written");
});

test("the full view rejects unreadable headers and preserves nested JSON and large IDs", async ({
  app,
}) => {
  await action(app, "Inspect token").click();
  const field = app.getByLabel("Test token", { exact: true });
  await field.fill(`a.${encode({ sub: "hidden-user" })}.sample`);
  await action(app, "Inspect").click();
  await action(app, "Show full JWT").click();
  await expect(app.getByText(/Couldn’t decode the JWT header/)).toBeVisible();
  await expect(app.locator(".full-claims pre")).toHaveCount(0);
  expect((await app.content()).includes("hidden-user")).toBe(false);
  await action(app, "Inspect another").click();
  const large = "999999999999999999999999";
  const payload = `{"large":${large},"deep":${"[".repeat(3500)}null${"]".repeat(3500)}}`;
  await field.fill(`${header}.${Buffer.from(payload).toString("base64url")}.sample`);
  await action(app, "Inspect").click();
  await action(app, "Show full JWT").click();
  const text = await app.locator(".full-claims pre").last().innerText();
  expect(text.replace(/\s/g, "") === payload).toBe(true);
  expect(text.length).toBeLessThan(220_000);
  await action(app, "Inspect another").click();
  expect((await app.content()).includes(large)).toBe(false);
});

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
  await action(app, "Show full JWT").click();
  await expect(app.locator(".full-claims")).toContainText("hidden-user");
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

test("a slow start blocks forms instead of discarding what the tester types", async ({ app }) => {
  // The background worker can need a moment to wake up. Hold its first answer back.
  await app.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime) as (
      message: unknown,
    ) => Promise<unknown>;
    let release = () => {};
    const held = new Promise<void>((done) => {
      release = done;
    });
    Object.assign(window, { release });
    Object.assign(chrome.runtime, {
      sendMessage: (message: unknown) => held.then(() => send(message)),
    });
  });
  await app.reload();
  await expect(app.getByText("Finding APIs…")).toBeVisible();
  await expect(action(app, "Add service alias")).toBeDisabled();
  await expect(action(app, "Add token")).toBeDisabled();
  await app.evaluate(() => (window as unknown as { release: () => void }).release());
  await action(app, "Add service alias").click();
  await app.getByLabel("Service alias").fill("Sample API");
  await action(app, "Save alias").click();
  await expect(action(app, "Assign test token")).toBeEnabled();
});
