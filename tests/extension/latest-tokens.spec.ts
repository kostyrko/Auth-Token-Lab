import { expect, type Page } from "@playwright/test";
import { action, powerSwitch, scenarioTest } from "../scenario-runner";
import {
  callApi,
  openLinkedWindow,
  openToolbar,
  popupClick,
  popupTexts,
  sampleJwt,
  startSite,
} from "./qa-tab";

type Setup = { site: Page; origin: string; other: string };
const test = scenarioTest.extend<{ qa: Setup }>({
  qa: async ({ app }, use) => {
    const fixture = await startSite();
    try {
      await app.context().setOffline(false);
      const site = await app.context().newPage();
      await site.goto(`${fixture.origin}/app`);
      await use({ site, ...fixture });
    } finally {
      await fixture.close();
    }
  },
});

const now = () => Math.floor(Date.now() / 1000);
const token = (name: string, extra: object = {}) =>
  sampleJwt({ aud: name, scope: "read", iat: now() - 60, exp: now() + 3600, ...extra });
const panel = (page: Page) => page.getByRole("region", { name: "Latest token per API" });
const row = (page: Page, name: string) =>
  panel(page)
    .locator(".latest-api")
    .filter({ has: page.getByRole("button", { name, exact: true }) });

/** Replace the clipboard with a variable, so a run never touches the system clipboard. */
async function trapClipboard(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          document.documentElement.dataset.copied = text;
        },
      },
    });
  });
  return () => page.evaluate(() => document.documentElement.dataset.copied);
}

test("one click on the QA tab shows the latest token for each API", async ({ app, qa }) => {
  const { site, origin } = qa;
  const old = token("old");
  await callApi(site, `${origin}/api/web/items`, `Bearer ${old}`);
  await openToolbar(app, site);
  // Nothing is read before the tester enables it, including earlier requests.
  await expect.poll(() => popupTexts(app, ".latest-tokens h2")).toEqual(["Latest token per API"]);
  await popupClick(app, "Enable on this tab");
  await expect
    .poll(() => popupTexts(app, ".latest-tokens > p"))
    .toContainEqual(expect.stringContaining("Waiting for a request"));

  const web = token("web");
  const reports = token("reports", { roles: ["auditor"] });
  await callApi(site, `${origin}/api/web/items`, `Bearer ${web}`);
  await callApi(site, `${origin}/api/web/items`, `Bearer ${web}`);
  await callApi(site, `${origin}/api/reports/run`, `Bearer ${reports}`);
  await callApi(site, `${origin}/api/management/open`);
  await callApi(site, `${origin}/api/orders/7`, "Basic TEST_BASIC");
  await expect
    .poll(() => popupTexts(app, ".latest-api .token-selector"))
    .toEqual([
      "Web API",
      "Reports API",
      "Management API",
      expect.stringMatching(/^127\.0\.0\.1:\d+\/api\/orders$/),
    ]);

  // The choice and tokens follow the tester to the separate window without a new setup.
  const view = await openLinkedWindow(app);
  await expect(row(view, "Web API")).toContainText("2 requests");
  await expect(row(view, "Reports API")).toContainText("1 request");
  await expect(row(view, "Reports API")).toContainText(/5\dm \d+s left|1h left/);
  const copied = await trapClipboard(view);
  await action(view, "Web API").click();
  await action(view, "Copy token").click();
  await expect(view.getByText("Copied token only")).toBeVisible();
  expect(await copied()).toBe(web);
  await action(view, "Reports API").click();
  await action(view, "Copy with Bearer").click();
  await expect.poll(copied).toBe(`Bearer ${reports}`);
  await view.locator(".latest-detail").getByText("JWT claims").click();
  await expect(view.locator(".latest-detail").getByText("auditor").first()).toBeVisible();

  // Say why there is no token, and never keep another kind of credential.
  await action(view, "Management API").click();
  await expect(view.locator(".latest-detail")).toContainText("no Authorization header");
  await view.getByRole("button", { name: /\/api\/orders$/ }).click();
  await expect(view.locator(".latest-detail")).toContainText("Only Bearer tokens are kept");
  const stored = await view.evaluate(async () =>
    JSON.stringify(await chrome.storage.session.get()),
  );
  expect(stored).not.toContain("TEST_BASIC");
  expect(stored).not.toContain(old);
  expect(await view.evaluate(() => chrome.storage.local.get())).toEqual({});
  await expect(view.locator("#target")).toContainText("127.0.0.1");
});

test("a new value becomes the latest and the old one stays comparable", async ({ app, qa }) => {
  const { site, origin } = qa;
  await openToolbar(app, site);
  await popupClick(app, "Enable on this tab");
  await expect.poll(() => popupTexts(app, "#power .power-state")).toEqual(["On"]);
  const first = token("web", { roles: ["viewer"] });
  const second = token("web", { roles: ["viewer", "admin"], exp: now() + 7200 });
  await callApi(site, `${origin}/api/web/items`, `Bearer ${first}`);
  await callApi(site, `${origin}/api/web/items`, `Bearer ${second}`);
  await callApi(site, `${origin}/api/management/open`, `Bearer ${second}`);
  const view = await openLinkedWindow(app);
  const copied = await trapClipboard(view);
  await expect(row(view, "Web API")).toContainText("token changed 1 time");
  await expect(row(view, "Web API")).toContainText("Same token as Management API");
  await action(view, "Web API").click();
  await action(view, "Copy token").click();
  await expect.poll(copied).toBe(second);

  await action(view, "What changed since the last token?").click();
  const change = view.getByRole("region", { name: "What changed", exact: true });
  await expect(change).toContainText("+ admin");
  await expect(change).toContainText("1h later");

  await view.getByText("Recent token changes (3)").click();
  const changes = view.locator(".token-changes > li");
  await expect(changes.locator(".badge")).toHaveText(["Latest", "Latest", "Previous"]);
  await expect(changes.first()).toContainText("same value as #2");
  await view.getByLabel("Filter token changes by API").selectOption({ label: "Web API" });
  await expect(changes).toHaveCount(2);
  await action(view, "Remove #1").click();
  await expect(changes).toHaveCount(1);
  await expect(view.getByText("Recent token changes (2)")).toBeVisible();
  await expect(action(view, "Clear previous tokens")).toBeDisabled();
});

test("only the enabled tab is read, through reloads and route changes, until Stop", async ({
  app,
  qa,
}) => {
  const { site, origin } = qa;
  await openToolbar(app, site);
  await popupClick(app, "Enable on this tab");
  await expect.poll(() => popupTexts(app, "#power .power-state")).toEqual(["On"]);
  const web = token("web");
  await callApi(site, `${origin}/api/web/items`, `Bearer ${web}`);
  const view = await openLinkedWindow(app);
  const copied = await trapClipboard(view);
  await expect(row(view, "Web API")).toContainText("1 request");

  // Another tab on the same site must never replace the token of the enabled tab.
  const second = await app.context().newPage();
  await second.goto(`${origin}/app`);
  await callApi(second, `${origin}/api/web/items`, `Bearer ${token("other-tab")}`);

  // A route change keeps the window linked. Before 0.7.0 it cleared the session.
  await site.evaluate(() => window.history.pushState({}, "", "/app/settings"));
  await callApi(site, `${origin}/api/web/items`, `Bearer ${web}`);
  await expect(row(view, "Web API")).toContainText("2 requests");
  await expect(view.getByText("Linked to original tab", { exact: true })).toBeVisible();

  // A reload ends the linked document, but the enabled tab continues.
  await site.reload();
  await expect(view.getByText(/^Disconnected\./)).toBeVisible();
  await view.setViewportSize({ width: 320, height: 600 });
  await expect(view.getByRole("button", { name: /^Reconnect to 127/ })).toBeInViewport();
  await expect(row(view, "Web API")).toContainText("2 requests");
  await callApi(site, `${origin}/api/reports/run`, `Bearer ${web}`);
  await action(view, "Web API").click();
  await expect(view.locator(".latest-detail")).toContainText("Use this API on the site again");
  await action(view, "Copy token").click();
  await expect(view.locator("#notice")).toContainText("Use this API on the site again");
  expect(await copied()).toBeUndefined();
  await callApi(site, `${origin}/api/web/items`, `Bearer ${web}`);
  await expect(view.locator(".latest-detail")).not.toContainText("Use this API on the site again");
  await action(view, "Copy token").click();
  await expect.poll(copied).toBe(web);

  await view.getByRole("button", { name: /^Reconnect to 127/ }).click();
  await expect(view.getByText("Linked to original tab", { exact: true })).toBeVisible();
  await expect(view.locator("main > section").first()).toHaveClass(/latest-tokens/);

  await action(view, "Pause reading").click();
  await expect(panel(view)).toContainText("Paused");
  await callApi(site, `${origin}/api/web/items`, `Bearer ${token("paused")}`);
  await action(view, "Resume reading").click();
  await callApi(site, `${origin}/api/reports/run`, `Bearer ${web}`);
  await expect(row(view, "Reports API")).toContainText("2 requests");
  await expect(row(view, "Web API")).toContainText("3 requests");

  await powerSwitch(view).click();
  await expect(action(view, "Enable on this tab")).toBeVisible();
  await callApi(site, `${origin}/api/web/items`, `Bearer ${web}`);
  expect(await view.evaluate(() => chrome.storage.session.get())).toEqual({ capture: null });
  await action(view, "History").click();
  const history = await view.getByRole("main").innerText();
  for (const label of ["Start", "Pause", "Resume", "Stop"])
    if (label !== "Start") expect(history).toContain(`${label} reading API tokens`);
  expect(history).not.toContain(web);
});

test("leaving the site or closing the tab clears every token", async ({ app, qa }) => {
  const { site, origin, other } = qa;
  await openToolbar(app, site);
  await popupClick(app, "Enable on this tab");
  await expect.poll(() => popupTexts(app, "#power .power-state")).toEqual(["On"]);
  await callApi(site, `${origin}/api/web/items`, `Bearer ${token("web")}`);
  const view = await openLinkedWindow(app);
  await expect(row(view, "Web API")).toContainText("1 request");
  await site.goto(`${other}/elsewhere`);
  await expect(panel(view)).toContainText("The tab left the QA site");
  await expect(row(view, "Web API")).toHaveCount(0);
  const stored = await view.evaluate(async () =>
    JSON.stringify(await chrome.storage.session.get()),
  );
  expect(stored).not.toContain("tokens");
});

test("a QA check uses the real tokens as evidence and still needs the server for a result", async ({
  app,
  qa,
}) => {
  const { site, origin } = qa;
  await openToolbar(app, site);
  await popupClick(app, "Enable on this tab");
  await expect.poll(() => popupTexts(app, "#power .power-state")).toEqual(["On"]);
  const web = token("web", { exp: now() - 5 });
  const call = async (path: string) => {
    await callApi(site, `${origin}${path}`, `Bearer ${web}`);
  };
  await call("/api/web/items");
  await call("/api/reports/run");
  const view = await openLinkedWindow(app);
  const copied = await trapClipboard(view);
  await expect(view.locator(".api-item")).toHaveCount(2);
  await action(view, "Reports API").click();
  await expect(view.locator("#target")).toHaveText(/127\.0\.0\.1:\d+ · Reports API/);
  await action(view, "QA site checks").click();
  const pick = (name: string) => view.getByRole("combobox", { name, exact: true });
  // The API chosen in Tokens is already selected here.
  await expect(pick("API").locator("option:checked")).toHaveText("Reports API");
  await pick("Check").selectOption({ label: "Inconsistent authorization" });
  await view.getByText("How to run and judge this check").click();
  for (const term of ["What it can find", "PASS", "FAIL", "INCONCLUSIVE", "Afterwards"])
    await expect(view.locator(".scenario-guide dt").getByText(term, { exact: true })).toBeVisible();
  await action(view, "Start baseline").click();
  await expect(action(view, "Check baseline")).toBeVisible();
  await call("/api/web/items");
  await call("/api/reports/run");
  await action(view, "Check baseline").click();
  for (const name of ["Reports API", "Web API"])
    await view
      .getByLabel(`Expected app behavior · ${name}`)
      .selectOption({ label: "Access denied" });
  await action(view, "Start comparison").click();
  await expect(action(view, "Check result")).toBeVisible();
  await call("/api/web/items");
  await call("/api/reports/run");
  await action(view, "Check result").click();
  const main = view.getByRole("main");
  await expect(main).toContainText("Both APIs were sent the same token.");
  await expect(main).toContainText("Web API was sent the same token before and after.");
  await expect(main).toContainText(/Web API answered HTTP 200 to a token whose expiry/);

  const result = view.getByRole("region", { name: "Result of this check" });
  await expect(result.locator("strong")).toHaveText(Array(3).fill("INCONCLUSIVE"));
  for (const name of ["Reports API", "Web API"]) {
    const part = view.getByRole("region", { name, exact: true });
    await part.getByLabel("Observed app behavior").selectOption({ label: "Access denied" });
    await part.getByText("Record server evidence (optional)").click();
    await part
      .getByLabel("Independent QA evidence")
      .selectOption({ label: "Data withheld for restricted role" });
  }
  await expect(result.locator("strong")).toHaveText(Array(3).fill("PASS"));
  await view
    .getByRole("region", { name: "Web API", exact: true })
    .getByLabel("Independent QA evidence")
    .selectOption({ label: "Data released to restricted role" });
  await expect(result.locator("strong")).toHaveText(["PASS", "FAIL", "FAIL"]);
  await action(view, "Copy result summary").click();
  await expect.poll(copied).toContain("Overall: FAIL");
  const summary = (await copied()) ?? "";
  expect(summary).toContain("Token: same after the change");
  for (const secret of [web, "127.0.0.1", "Web API", "Reports API"])
    expect(summary).not.toContain(secret);
});

test("the token view fits narrow windows and works by keyboard in both themes", async ({
  app,
  qa,
}) => {
  const { site, origin } = qa;
  await openToolbar(app, site);
  await popupClick(app, "Enable on this tab");
  await expect.poll(() => popupTexts(app, "#power .power-state")).toEqual(["On"]);
  await callApi(site, `${origin}/api/web/items`, `Bearer ${token("web")}`);
  await callApi(site, `${origin}/api/a-very-long-word/items`, `Bearer ${token("long")}`);
  const view = await openLinkedWindow(app);
  await expect(panel(view).locator(".latest-api")).toHaveCount(2);
  for (const width of [320, 440, 760])
    for (const colorScheme of ["light", "dark"] as const) {
      await view.setViewportSize({ width, height: 600 });
      await view.emulateMedia({ colorScheme });
      await expect(view.locator("html")).toHaveAttribute("data-theme", colorScheme);
      expect(await view.locator("main").evaluate((m) => m.scrollWidth <= m.clientWidth)).toBe(true);
    }
  await action(view, "Web API").focus();
  await view.keyboard.press("Enter");
  await expect(action(view, "Web API")).toHaveAttribute("aria-expanded", "true");
  await expect(action(view, "Copy token")).toBeVisible();
  // Live updates must not steal the keyboard position or close what is open.
  await action(view, "Copy token").focus();
  await callApi(site, `${origin}/api/web/items`, `Bearer ${token("web-new", { roles: ["x"] })}`);
  await callApi(site, `${origin}/api/reports/run`);
  await expect(panel(view).locator(".latest-api")).toHaveCount(3);
  await action(view, "Pause reading").focus();
  await callApi(site, `${origin}/api/management/open`);
  await expect(panel(view).locator(".latest-api")).toHaveCount(4);
  await expect(action(view, "Pause reading")).toBeFocused();
});

test("get a new token reports what the app really sent, and cURL hides private parts", async ({
  app,
  qa,
}) => {
  const { site, origin } = qa;
  // A stand-in for an app that reads its saved token on load.
  await site.addInitScript(() => {
    const saved = localStorage.getItem("saved");
    if (saved)
      void fetch("/api/reports/8841/run?email=QUERY_MARKER", {
        method: "POST",
        headers: { Authorization: `Bearer ${saved}` },
      });
  });
  const first = token("first");
  const second = token("second");
  await openToolbar(app, site);
  const view = await openLinkedWindow(app);
  await action(view, "Enable on this tab").click();
  await expect(view.getByText("Waiting for a request.")).toBeVisible();
  await site.evaluate((value) => localStorage.setItem("saved", value), first);
  await site.reload();
  await action(view, "Reports API").click();
  const detail = view.locator(".latest-detail");
  await action(view, "Get a new token").click();
  await expect(detail).toContainText("The app sent the same token again");
  await expect(action(view, "Open Storage")).toBeVisible();
  await expect(view.getByText("Linked to original tab", { exact: true })).toBeVisible();

  await site.evaluate((value) => localStorage.setItem("saved", value), second);
  await action(view, "Get a new token").click();
  await expect(detail).toContainText("The app got a new token");

  const copied = await trapClipboard(view);
  await view.getByText("Copy as cURL", { exact: true }).click();
  await action(view, "Copy template").click();
  await expect.poll(copied).toContain("--request POST");
  expect(await copied()).toContain(`'${origin}/api/reports/{id}/run'`);
  expect(await copied()).toContain('"Authorization: Bearer $TOKEN"');
  await action(view, "Copy with token").click();
  await expect.poll(copied).toContain(`'Authorization: Bearer ${second}'`);
  expect(await copied()).toContain("/api/reports/8841/run'");
  expect(await copied()).not.toContain("QUERY_MARKER");
});

test("the switch above the tabs turns token reading on and off from any view", async ({
  app,
  qa,
}) => {
  const { site, origin } = qa;
  await callApi(site, `${origin}/api/web/items`);
  await openToolbar(app, site);
  const popup = () => popupTexts(app, "#power .power-state");
  await expect.poll(popup).toEqual(["Off"]);
  const view = await openLinkedWindow(app);
  const power = powerSwitch(view);
  await expect(power).toHaveAttribute("aria-checked", "false");
  await expect(power).toHaveAccessibleDescription("Turn on to read the tokens this tab sends.");
  for (const name of [
    "Storage",
    "Simulator",
    "History",
    "Export",
    "Compare",
    "Inject",
    "Generate tests",
    "Settings",
    "Tokens",
  ]) {
    await action(view, name).click();
    await expect(power, name).toBeInViewport({ ratio: 1 });
    await expect(power, name).toBeEnabled();
  }

  // On from a view that shows no tokens, by keyboard. The keyboard position stays.
  await action(view, "Export").click();
  await power.focus();
  await view.keyboard.press("Space");
  await expect(power).toHaveAttribute("aria-checked", "true");
  await expect(power).toBeFocused();
  await expect(power).toHaveAccessibleDescription("Turning this off clears captured tokens.");
  // The popup and the window show the same state.
  await expect.poll(popup).toEqual(["On"]);
  await callApi(site, `${origin}/api/web/items`, `Bearer ${token("web")}`);
  await action(view, "Tokens").click();
  await expect(row(view, "Web API")).toContainText("1 request");
  await action(view, "Pause reading").click();
  await expect(power).toContainText("Paused");
  await expect(power).toHaveAttribute("aria-checked", "true");

  await action(view, "History").click();
  await power.click();
  await expect(power).toHaveAttribute("aria-checked", "false");
  await expect(view.locator("#notice")).toHaveText(
    "Token reading is off. Captured tokens were cleared.",
  );
  await expect.poll(popup).toEqual(["Off"]);
  expect(await view.evaluate(() => chrome.storage.session.get("capture"))).toEqual({
    capture: null,
  });

  await action(view, "Demo").click();
  await action(view, "Continue").click();
  await expect(power).toBeDisabled();
});

test("APIs are listed by address, without IDs, and stay out of history and exports", async ({
  app,
  qa,
}) => {
  const { site, origin, other } = qa;
  const host = new URL(origin).host;
  for (const path of [
    "/api/v2/orders/8841?email=QUERY_MARKER",
    "/api/v2/orders/9000/items",
    "/api/customers/anna@example.test",
    "/api/web/items",
  ])
    await callApi(site, origin + path);
  await callApi(site, `${other}/api/orders/7`);
  await openToolbar(app, site);
  const view = await openLinkedWindow(app);
  const rows = view.locator(".api-item");
  // Different addresses on one site have their own rows.
  await expect(rows.locator("strong")).toHaveText([
    `${host}/api/v2/orders`,
    `${host}/api/customers`,
    "Web API",
    `${new URL(other).host}/api/orders`,
  ]);
  await expect(rows.first()).toContainText("2 requests");
  await expect(rows.nth(2).locator(".api-address")).toHaveText(`${host}/api/web`);
  await expect(view.locator("body")).not.toContainText(/QUERY_MARKER|anna|8841/);

  // A custom name replaces the address in both lists. The address stays below it.
  await rows.first().getByRole("button", { name: "Rename" }).click();
  await view.getByLabel("Service alias").fill("Shop orders");
  await action(view, "Save alias").click();
  await powerSwitch(view).click();
  await callApi(site, `${origin}/api/v2/orders/1`, `Bearer ${token("orders")}`);
  await expect(row(view, "Shop orders").locator(".api-address")).toHaveText(
    `${host}/api/v2/orders`,
  );
  await callApi(site, `${origin}/api/customers/2`, `Bearer ${token("customers")}`);
  await action(view, `${host}/api/customers`).click();
  await expect(view.locator("#target")).toHaveText(`${host}/api/customers`);
  for (const width of [320, 440]) {
    await view.setViewportSize({ width, height: 600 });
    expect(await view.locator("main").evaluate((m) => m.scrollWidth <= m.clientWidth)).toBe(true);
  }
  for (const name of ["History", "Export", "Generate tests"]) {
    await action(view, name).click();
    await expect(view.getByRole("main")).not.toContainText(
      /127\.0\.0\.1|localhost|customers|orders/,
    );
  }
});
