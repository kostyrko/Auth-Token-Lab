import { expect, type Page, test } from "@playwright/test";
import { build } from "vite";

let code: string;

test.beforeAll(async () => {
  const bundle = await build({
    configFile: false,
    logLevel: "silent",
    build: { write: false, rolldownOptions: { input: "tests/ui/fixtures/token-panel.ts" } },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!result || !("output" in result)) throw new Error("Missing test bundle");
  const entry = result.output.find((item) => item.type === "chunk" && item.isEntry);
  if (entry?.type !== "chunk") throw new Error("Missing test entry");
  code = entry.code;
});

test.beforeEach(async ({ page }) => {
  await page.setContent("<!doctype html><body></body>");
  await page.addScriptTag({ type: "module", content: code });
});

test("rejects line breaks before normalization, and cancel clears the draft", async ({ page }) => {
  const add = page.getByRole("button", { name: "Add token" });
  await add.click();
  const field = page.getByLabel("Test token", { exact: true });
  await expect(field).toHaveAttribute("type", "password");
  await expect(field).toHaveAttribute("autocomplete", "off");
  await expect(field).toHaveAttribute("spellcheck", "false");
  await expect(page.getByRole("button", { name: /Use sample/ })).toHaveCount(0);
  await field.fill("TEST_A");
  await field.evaluate((input) => {
    const data = new DataTransfer();
    data.setData("text/plain", "TEST_A\r\nTEST_B");
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true }));
  });
  await expect(page.getByRole("alert")).toHaveText("Use one line without spaces inside the token.");
  expect((await field.inputValue()).length).toBe(0);
  await field.fill("TEST_A");
  await field.press("Escape");
  await add.click();
  expect((await field.inputValue()).length).toBe(0);
});

test("requires explicit services and keeps an accepted value out of HTML", async ({ page }) => {
  await page.getByRole("button", { name: "Add token" }).click();
  const field = page.getByLabel("Test token", { exact: true });
  const assign = page.getByRole("button", { name: "Assign", exact: true });
  await field.fill("TEST_A");
  await assign.click();
  await expect(page.getByRole("alert")).toHaveText("Select at least one API for this token.");
  await expect(
    page.getByRole("group", { name: "Which APIs should use this token?" }),
  ).toBeFocused();
  await expect(field).toHaveValue("TEST_A");
  await page.getByLabel("Web API").check();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByLabel("Management API").check();
  await field.fill("Bearer Bearer TEST_A");
  await assign.click();
  await expect(page.getByRole("alert")).toHaveText("Keep at most one Bearer prefix.");
  expect((await field.inputValue()).length).toBe(0);
  await field.fill("Bearer TEST_A");
  await assign.click();
  await expect(page.getByText("Web API + Management API", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.body.outerHTML.includes("TEST_A"))).toBe(false);
  await page.getByRole("button", { name: "Clear session" }).click();
  await expect(page.getByText("Web API + Management API", { exact: true })).toHaveCount(0);
});

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function card(page: Page, id: string) {
  return page.getByRole("region", { name: `Session ${id}`, exact: true });
}

async function changeManagement(page: Page, id = "A") {
  await button(page, `Session ${id}`).click();
  await card(page, id)
    .getByText(/Used by/)
    .click();
  await button(page, "Change Management API").click();
}

test("the Demo split gives Management its own timed sample and preserves the other two", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2030-01-01T10:11:36Z"));
  await button(page, "Demo").click();
  await changeManagement(page);
  await expect(button(page, "Only Management API")).toBeFocused();
  await button(page, "Only Management API").click();
  await button(page, "Use sample C").click();
  await button(page, "Replace assignment").click();
  await expect(button(page, "Session C")).toBeFocused();
  await expect(page.getByRole("status")).toHaveText(
    "Management API now uses Session C. Web API and Reports API are unchanged.",
  );
  await expect(card(page, "C")).toContainText("Demo · Synthetic times");
  await expect(card(page, "C")).toContainText("30m 0s left");
  for (const [id, service] of [
    ["A", "Web"],
    ["B", "Reports"],
    ["C", "Management"],
  ] as const) {
    await button(page, `Session ${id}`).click();
    const active = card(page, id);
    await expect(active.locator(".token-services")).toHaveText(`${service} API`);
    const value = active.locator(".token-value code");
    await expect(value).toHaveText("••••••••");
    await button(page, "Reveal").click();
    await expect(value).toHaveText(`TEST_${id}`);
    await button(page, "Hide").click();
  }
});

test("editing a built-in sample replaces its simulated dates with manual token data", async ({
  page,
}) => {
  await button(page, "Demo").click();
  await changeManagement(page);
  await button(page, "Use sample C").click();
  await page.getByLabel("Test token", { exact: true }).fill("TEST_CUSTOM");
  await button(page, "Replace assignment").click();
  await expect(card(page, "C")).toContainText("Manual");
  await expect(card(page, "C")).toContainText("Opaque · Expiry unknown");
});

test("single and shared assignments require a review and reject a stale revision", async ({
  page,
}) => {
  await button(page, "Demo").click();
  await expect(page.getByRole("region")).toHaveCount(2);
  await changeManagement(page);
  await expect(page.getByRole("checkbox", { name: /Management/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /Web/ })).not.toBeChecked();
  await button(page, "All services using A").click();
  await expect(page.getByRole("checkbox", { name: /Web/ })).toBeChecked();
  await button(page, "Cancel").click();
  await expect(card(page, "A")).toContainText("Web API + Management API");
  await changeManagement(page);
  await page.getByLabel("Test token", { exact: true }).fill("TEST_C");
  await button(page, "Replace assignment").click();
  await expect(page.getByRole("region")).toHaveCount(3);
  await expect(card(page, "A")).toContainText("Web API");
  await expect(card(page, "A")).not.toContainText("Management API");
  await expect(card(page, "B")).toContainText("Reports API");
  await expect(card(page, "C")).toContainText("Management API");
  await changeManagement(page, "C");
  await page.getByLabel("Use existing session").selectOption("A");
  await button(page, "Replace assignment").click();
  await expect(page.getByRole("region")).toHaveCount(2);
  await expect(card(page, "A")).toContainText("Web API + Management API");
  await changeManagement(page);
  await button(page, "All services using A").click();
  await page.getByLabel("Test token", { exact: true }).fill("TEST_D");
  await button(page, "Invalidate assignment").click();
  await button(page, "Replace assignment").click();
  await expect(page.getByRole("status")).toHaveText("Reassign required");
  await expect(card(page, "A")).toContainText("Web API + Management API");
});

async function assign(page: Page, service: string, input: string) {
  await button(page, "Add token").click();
  await page.getByRole("checkbox", { name: service, exact: true }).check();
  await page.getByLabel("Test token", { exact: true }).fill(input);
  await button(page, "Assign").click();
}

test("copies the selected record with one explicit scheme and rejects denied writes", async ({
  page,
}) => {
  await assign(page, "Web API", "  bEaReR  TEST_A  ");
  await button(page, "Copy token").click();
  await expect(page.getByRole("status")).toContainText("Clipboard blocked");
  await button(page, "Accept writes").click();
  await expect(page.locator("#receipt")).toHaveText("No write");
  await button(page, "Copy token").click();
  await expect(page.locator("#receipt")).toHaveText("Raw A");
  await expect(page.getByRole("status")).toHaveText("Copied token only");
  await button(page, "Copy with Bearer").click();
  await expect(page.locator("#receipt")).toHaveText("Bearer A");
  await expect(page.getByRole("status")).toHaveText("Copied with Bearer prefix");
  await assign(page, "Reports API", "TEST_B");
  await button(page, "Copy with Bearer").click();
  await expect(page.locator("#receipt")).toHaveText("Bearer B");
  await button(page, "Session A").click();
  await button(page, "Copy token").click();
  await expect(page.locator("#receipt")).toHaveText("Raw A");
});

test("clearing a session invalidates a late clipboard acknowledgement", async ({ page }) => {
  await assign(page, "Web API", "TEST_A");
  await button(page, "Defer write").click();
  await button(page, "Copy token").click();
  await expect(button(page, "Copy with Bearer")).toBeDisabled();
  await button(page, "Clear session").click();
  await button(page, "Complete write").click();
  await expect(page.getByRole("status")).toBeEmpty();
});

test("reveal hides on timeout, focus loss, card change and clear", async ({ page }) => {
  await page.clock.install();
  await assign(page, "Web API", "TEST_A");
  await assign(page, "Reports API", "TEST_B");
  const visible = () =>
    page.evaluate(() => document.querySelector("main")?.textContent.includes("TEST_B"));
  const reveal = button(page, "Reveal");
  await reveal.click();
  expect(await visible()).toBe(true);
  await page.clock.fastForward(10_000);
  expect(await visible()).toBe(false);
  await reveal.click();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  expect(await visible()).toBe(false);
  await reveal.click();
  await button(page, "Session A").click();
  expect(await visible()).toBe(false);
  await button(page, "Session B").click();
  expect(await visible()).toBe(false);
  await reveal.click();
  await button(page, "Clear session").click();
  expect(await visible()).toBe(false);
  await expect(reveal).toHaveCount(0);
});

function jwt(payload: unknown) {
  return `e30.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.test`;
}

test("time claims display only the allowlisted dates and an independent TTL comparison", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(1500000));
  await assign(
    page,
    "Web API",
    jwt({ iat: 0, exp: 2700, aud: "SYNTHETIC_AUD", sub: "<img src=x>" }),
  );
  await expect(card(page, "A")).toContainText("JWT · Unverified");
  await card(page, "A").getByText("Issued, usable and expiry times").click();
  await expect(card(page, "A")).toContainText("45 min (2700 s)");
  await expect(card(page, "A")).toContainText("30 min (1800 s)");
  await expect(card(page, "A")).toContainText("+900 s · MISMATCH");
  await expect(card(page, "A")).toContainText("Not declared");
  await expect(card(page, "A").locator("img")).toHaveCount(0);
  expect(
    await page.evaluate(() => document.querySelector("main")?.outerHTML.includes("SYNTHETIC_AUD")),
  ).toBe(false);
  await assign(page, "Reports API", jwt({ iat: 900, exp: 2700, aud: "SYNTHETIC_AUD" }));
  await card(page, "B").getByText("Issued, usable and expiry times").click();
  await expect(card(page, "B")).toContainText("0 s · MATCH");
  for (const id of ["A", "B"]) await expect(card(page, id)).toContainText("20m 0s left");
  await expect(page.getByRole("region")).toHaveCount(2);
});

test("opaque values, damaged JWTs and unsupported JWE have distinct explanations", async ({
  page,
}) => {
  await assign(page, "Web API", "TEST_A");
  await assign(page, "Management API", "a.!.c");
  await assign(page, "Reports API", "a.b.c.d.e");
  await expect(card(page, "A")).toContainText("Opaque · Expiry unknown");
  await expect(card(page, "B")).toContainText("Malformed token");
  await expect(card(page, "C")).toContainText("Unsupported JWE");
});

test("starts with two independent clocks and sends only a copy of the times to simulation", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2030-01-01T10:11:36Z"));
  await button(page, "Demo").click();
  await expect(card(page, "A")).toContainText("18m 24s left");
  await expect(card(page, "B")).toContainText("3m 24s left");
  await expect(card(page, "A").getByText("Expiring soon")).toBeHidden();
  await expect(card(page, "B").getByText("Expiring soon")).toBeVisible();
  await expect(card(page, "A")).toContainText("10:30:00 UTC");
  await expect(card(page, "B")).toContainText("10:15:00 UTC");
  await button(page, "Simulate").click();
  await expect(page.locator("#receipt")).toHaveText("Times only");
  await button(page, "Tick").click();
  await expect(card(page, "A")).toContainText("18m 24s left");
  await page.clock.setFixedTime(new Date("2030-01-01T10:24:59Z"));
  await button(page, "Tick").click();
  await expect(card(page, "B")).toContainText("Expired");
  await expect(card(page, "A")).toContainText("5m 1s left");
  await expect(page.locator("#alerts")).toHaveText("0");
  await page.clock.setFixedTime(new Date("2030-01-01T10:25:00Z"));
  await button(page, "Tick").click();
  await button(page, "Tick").click();
  await expect(card(page, "A").getByText("Expiring soon")).toBeVisible();
  await expect(page.locator("#alerts")).toHaveText("1");
  await page.clock.setFixedTime(new Date("2030-01-01T11:00:00Z"));
  await button(page, "Tick").click();
  await expect(card(page, "A")).toContainText("Expired");
  await expect(card(page, "A").getByText("Expiring soon")).toBeHidden();
  await expect(page.locator("#alerts")).toHaveText("1");
});

test("unknown expiry stays unknown and a future start says so in plain words", async ({ page }) => {
  await page.clock.setFixedTime(new Date(1500000));
  await assign(page, "Web API", jwt({ nbf: 1600 }));
  await expect(card(page, "A")).toContainText("Not valid yet");
  await expect(card(page, "A")).toContainText("Expiry unknown");
  await expect(card(page, "A").getByText("Expiring soon")).toBeHidden();
  await page.clock.setFixedTime(new Date(1600000));
  await button(page, "Tick").click();
  await expect(card(page, "A")).toContainText("No expiry time");
  await expect(card(page, "A").getByText("Expiring soon")).toBeHidden();
});
