import { expect } from "@playwright/test";
import { action, scenarioTest as test } from "../scenario-runner";

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (claims: object) => `${part({ alg: "none", typ: "JWT" })}.${part(claims)}.sig`;

test("two pasted JWTs show changed roles, permissions, audience and expiry", async ({ app }) => {
  await app.setViewportSize({ width: 320, height: 480 });
  await action(app, "Inspect token").click();
  const summary = app.getByText("Compare two JWTs", { exact: true });
  await summary.focus();
  await app.keyboard.press("Enter");
  const first = app.getByLabel(/^First JWT/);
  const second = app.getByLabel(/^Second JWT/);
  await action(app, "Compare tokens").click();
  await expect(first).toBeFocused();
  await expect(app.getByRole("alert").last()).not.toBeEmpty();
  await first.fill(jwt({ aud: "web", roles: ["viewer"], sub: "PRIVATE_A", exp: 60 }));
  await second.fill(
    `Bearer ${jwt({ aud: "reports", roles: ["viewer", "admin"], sub: "PRIVATE_B", exp: 3660 })}`,
  );
  await second.press("Enter");
  const result = app.getByRole("region", { name: "JWT comparison" });
  await expect(result).toContainText("+ admin");
  await expect(result).toContainText("+ reports");
  await expect(result).toContainText("− web");
  await expect(result).toContainText("1h later");
  await expect(result).toContainText("sub (changed)");
  await expect(result).not.toContainText("PRIVATE_");
  // The pasted values are gone as soon as the result is on screen.
  await expect(first).toHaveValue("");
  await expect(second).toHaveValue("");
  expect(await app.locator("main").evaluate((m) => m.scrollWidth <= m.clientWidth)).toBe(true);
  await first.fill("TEST_OPAQUE");
  await second.fill("TEST_OPAQUE");
  await action(app, "Compare tokens").click();
  await expect(result).toContainText("Only readable JWTs can be compared");
  await summary.click();
  await expect(app.locator("[aria-label='JWT comparison']")).toBeEmpty();
  expect(await app.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("claims are searchable in plain language and time problems need no click", async ({ app }) => {
  await app.clock.setFixedTime(new Date(1_800_000_000_000));
  await action(app, "Inspect token").click();
  const field = app.getByLabel("Test token", { exact: true });
  await field.fill(
    jwt({
      roles: ["auditor"],
      email: "PRIVATE_MAIL",
      tenant: "PRIVATE_TENANT",
      exp: 1_800_000_600_000,
    }),
  );
  await action(app, "Inspect").click();
  await expect(app.getByLabel("Time field checks")).toContainText("milliseconds");
  await app.getByText(/^Search and explain all claims/).click();
  const list = app.locator(".claims-found > li");
  await expect(list).toHaveCount(4);
  const search = app.getByRole("searchbox", { name: "Search claims" });
  await search.fill("role");
  await expect(list.first()).toContainText("roles");
  await search.fill("nothing-like-this");
  await expect(app.getByText(/A missing claim can be the defect/)).toBeVisible();
  // Escape clears the search and keeps the view open.
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(list).toHaveCount(4);
  await app.getByLabel("Filter claims by group").selectOption("Personal");
  await expect(list).toHaveCount(1);
  await expect(app.locator(".claims-explorer")).not.toContainText("PRIVATE_");
});

test("a second warning threshold can be set and a token warns once for each", async ({ app }) => {
  await app.clock.install({ time: new Date(1_800_000_000_000) });
  await action(app, "Settings").click();
  await expect(app.getByLabel(/^Final warning/)).toHaveValue("1");
  await app.getByLabel(/^Final warning/).fill("2");
  await app.getByLabel(/^Final warning/).press("Tab");
  await action(app, "Tokens").click();
  await action(app, "Add service alias").click();
  await app.getByLabel("Service alias", { exact: true }).fill("Web API");
  await action(app, "Save alias").click();
  await action(app, "Assign test token").click();
  await app.getByLabel("Test token", { exact: true }).fill(jwt({ exp: 1_800_000_310 }));
  await action(app, "Assign").click();
  await app.clock.runFor(12_000);
  await expect(app.locator("#notice")).toHaveText("Session A is expiring soon");
  await app.clock.runFor(180_000);
  await app.clock.runFor(1000);
  await action(app, "History").click();
  await expect(app.getByText("EXPIRING", { exact: true })).toHaveCount(2);
});
