import { expect, type Page } from "@playwright/test";
import { startFixtures } from "../fixtures/server";
import { action, scenarioTest } from "../scenario-runner";

type Linked = { workspace: Page; site: Page; unrelated: Page };
const test = scenarioTest.extend<{ linked: Linked }>({
  linked: async ({ app }, use) => {
    const context = app.context();
    const browser = context.browser();
    if (!browser) throw new Error("Missing Chromium instance");
    const fixture = await startFixtures(() => {});
    try {
      await context.route(/^https?:/, (route) =>
        new URL(route.request().url()).origin === fixture.origins.O1
          ? route.continue()
          : route.abort(),
      );
      await context.setOffline(false);
      const unrelated = await context.newPage();
      await unrelated.goto(`${fixture.origins.O1}/empty`);
      const site = await context.newPage();
      await site.goto(`${fixture.origins.O1}/a`);
      await site.locator("#status[data-state=ready]").waitFor();
      await site.bringToFront();

      // A real extension action grants activeTab. This command requires a tab target.
      const cdp = await browser.newBrowserCDPSession();
      const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
      const target = targetInfos.find((item) => item.url === site.url());
      if (!target) throw new Error("Missing fixture tab");
      await cdp.send("Extensions.triggerAction", {
        id: new URL(app.url()).hostname,
        targetId: target.targetId,
      });
      await expect
        .poll(() =>
          app.evaluate(() => {
            const [view] = chrome.extension.getViews({ type: "popup" });
            return view?.document.querySelectorAll(".api-item").length;
          }),
        )
        .toBe(3);

      // Give the toolbar a token and a distinct history event before opening the window.
      await app.evaluate(() => {
        const doc = chrome.extension.getViews({ type: "popup" })[0]?.document;
        if (!doc) throw new Error("Missing toolbar popup");
        const click = (label: string) => {
          const button = Array.from(doc.querySelectorAll("button")).find(
            (b) => b.textContent === label,
          );
          if (!button) throw new Error(`Missing ${label}`);
          button.click();
        };
        click("Assign test token");
        const token = doc.querySelector<HTMLInputElement>('input[type="password"]');
        if (!token) throw new Error("Missing test token input");
        token.value = "TEST_TOOLBAR";
        click("Assign");
      });
      await app.waitForFunction(
        () =>
          chrome.extension.getViews({ type: "popup" })[0]?.document.querySelector(".token-card"),
        undefined,
        { polling: 100 },
      );
      const opened = context.waitForEvent("page", { timeout: 5000 });
      await app.evaluate(() => {
        const [view] = chrome.extension.getViews({ type: "popup" });
        view?.document.querySelector<HTMLButtonElement>("#separate-window")?.click();
        view?.document.querySelector<HTMLButtonElement>("#continue")?.click();
      });
      const workspace = await opened;
      await expect(workspace).toHaveURL(new URL("popup.html#workspace", app.url()).href);
      await expect(workspace.locator(".api-item")).toHaveCount(3);
      await use({ workspace, site, unrelated });
    } finally {
      await fixture.close();
    }
  },
});

test("the separate window scans only the original document and starts its own session", async ({
  linked: { workspace, site, unrelated },
}) => {
  const linked = workspace.getByText("Linked to original tab", { exact: true });
  await expect(linked).toBeVisible();
  const rows = workspace.locator(".api-item");
  await expect(rows.locator("strong")).toHaveText(["Web API", "Management API", "Reports API"]);
  const counts = (web: number) => [
    `Detected · Known prefix · ${web} requests`,
    "Detected · Known prefix · 1 request",
    "Detected · Known prefix · 1 request",
  ];
  await expect(rows.locator(".small")).toHaveText(counts(2));
  await expect(rows.locator(".badge")).toHaveText(Array(3).fill("Unassigned"));
  const tokens = workspace.locator(".token-card");
  await expect(tokens).toHaveCount(0);
  await action(workspace, "History").click();
  await expect(workspace.getByLabel("Filter by source")).toBeVisible();
  await expect(workspace.getByText("ASSIGNED", { exact: true })).toHaveCount(0);
  await action(workspace, "Tokens").click();

  const web = rows.filter({ hasText: "Web API" });
  await web.getByRole("button", { name: "Assign test token" }).click();
  await workspace.getByLabel("Test token", { exact: true }).fill("TEST_WINDOW");
  await action(workspace, "Assign").click();
  await expect(web.locator(".badge")).toHaveText("Session A");
  await expect(tokens).toContainText("Web API");

  // The selected tab in the original browser window now has no API traffic.
  await unrelated.bringToFront();
  await site.evaluate(() => window.dispatchEvent(new Event("atl:advance")));
  await site.locator("#status[data-state=advanced]").waitFor();
  await workspace.bringToFront();
  const refresh = action(workspace, "Refresh APIs");
  await refresh.click();
  await expect(rows.locator(".small")).toHaveText(counts(3));
  await expect(linked).toBeVisible();
  await expect(web.locator(".badge")).toHaveText("Session A");
  await expect(tokens).toContainText("Web API");

  await site.reload();
  await site.locator("#status[data-state=ready]").waitFor();
  await expect(workspace.getByText(/^Disconnected\. Open a new window/)).toBeVisible();
  await expect(linked).toHaveCount(0);
  await expect(tokens).toHaveCount(0);
  await expect(rows).toHaveCount(0);
  await expect(refresh).toHaveCount(0);
});

test("test tokens follow the selected API across replacement and a rescan", async ({
  linked: { workspace, site },
}) => {
  const expiry = Math.floor(Date.now() / 1000) + 3600;
  await workspace.setViewportSize({ width: 440, height: 600 });
  const sample = `e30.${Buffer.from(JSON.stringify({ scope: "reports:run", exp: expiry })).toString("base64url")}.test`;
  // Check only the synthetic sample identity and format. Keep the system clipboard untouched.
  await workspace.evaluate((sample) => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(value: string) {
          document.body.dataset.copy =
            value === sample
              ? "reports"
              : value === `Bearer ${sample}`
                ? "reports-bearer"
                : value === "TEST_WEB"
                  ? "web"
                  : value === "TEST_UPDATED"
                    ? "updated"
                    : "unknown";
        },
      },
    });
  }, sample);
  const api = workspace.getByRole("combobox", { name: "API", exact: true });
  const input = workspace.getByLabel("Test token", { exact: true });
  async function save(value: string) {
    await input.fill(value);
    await action(workspace, "Save token").click();
    await expect(workspace.getByText(/^Last supplied by you/)).toBeVisible();
  }
  async function copy(format: string, expected: string) {
    await action(workspace, format).click();
    await expect(workspace.locator("body")).toHaveAttribute("data-copy", expected);
  }
  await action(workspace, "Test this tab").click();
  await expect(workspace.getByRole("heading", { name: new URL(site.url()).host })).toBeVisible();
  await expect(action(workspace, "Copy token")).toHaveCount(0);
  await api.selectOption({ label: "Web API" });
  await save("TEST_WEB");
  await api.selectOption({ label: "Reports API" });
  await save(`Bearer ${sample}`);
  await expect(action(workspace, "Copy with Bearer")).toBeInViewport({ ratio: 1 });
  await expect(workspace.locator(".token-value code")).toHaveText("••••••••");
  await workspace.getByText("JWT claims", { exact: true }).click();
  await expect(workspace.getByText("reports:run", { exact: true })).toBeInViewport();
  await expect(workspace.getByText("Expires at (exp)")).toBeVisible();
  await copy("Copy token", "reports");
  await copy("Copy with Bearer", "reports-bearer");
  await api.selectOption({ label: "Web API" });
  await expect(workspace.getByText("reports:run", { exact: true })).toHaveCount(0);
  await copy("Copy token", "web");
  await api.selectOption({ label: "Reports API" });
  await action(workspace, "Replace token").click();
  await input.fill("TEST_OLD");
  await expect(action(workspace, "Refresh APIs")).toBeDisabled();
  await input.evaluate((node) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "TEST_FIRST\nTEST_SECOND");
    node.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }));
  });
  await expect(input).toHaveValue("");
  await expect(workspace.getByRole("alert")).toContainText("one line");
  await input.fill("a b");
  await action(workspace, "Save token").click();
  await expect(workspace.getByRole("alert")).toContainText("one line");
  await action(workspace, "Cancel").click();
  await copy("Copy token", "reports");
  await action(workspace, "Replace token").click();
  await save("TEST_UPDATED");
  await action(workspace, "Refresh APIs").click();
  await copy("Copy token", "updated");
  await action(workspace, "Back to tokens").click();
  await expect(workspace.locator(".api-item .badge")).toHaveText([
    "Session A",
    "Unassigned",
    "Session C",
  ]);
  await action(workspace, "Test this tab").click();
  await action(workspace, "Stop testing").click();
  await workspace.getByRole("dialog").getByRole("button", { name: "Stop testing" }).click();
  await expect(workspace.locator(".token-card, .api-item")).toHaveCount(0);
  await expect(action(workspace, "Test this tab")).toHaveCount(0);
});

async function testTokenTools(workspace: Page) {
  await workspace.setViewportSize({ width: 440, height: 600 });
  await workspace.evaluate(() => {
    const state = document.body.dataset;
    state.writes = "0";
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(value: string) {
          state.writes = String(Number(state.writes) + 1);
          if (state.blocked) throw new Error("TEST_CLIPBOARD_ERROR");
          state.copy =
            value === "Bearer TEST_FIRST"
              ? "first-bearer"
              : value === "TEST_SECOND"
                ? "second"
                : "unexpected";
        },
      },
    });
  });
  await action(workspace, "Test this tab").click();
  const api = workspace.getByRole("combobox", { name: "API", exact: true });
  await api.selectOption({ label: "Web API" });
  return {
    api,
    format: workspace.getByRole("combobox", { name: "After saving" }),
    keep: workspace.getByRole("checkbox", { name: "Keep my last 10 test tokens" }),
    recent: workspace.getByRole("region", { name: "Recent test tokens" }),
    body: workspace.locator("body"),
    async save(value: string) {
      await workspace.getByLabel("Test token", { exact: true }).fill(value);
      await action(workspace, "Save token").click();
    },
  };
}

test("after saving copies only on success for the opted-in API and reports a blocked clipboard", async ({
  linked: { workspace },
}) => {
  const { api, format, keep, body, save } = await testTokenTools(workspace);
  await expect(keep).not.toBeChecked();
  await expect(keep).toBeInViewport();
  await expect(format).toHaveValue("");
  await format.selectOption({ label: "Copy with Bearer" });
  await save("Bearer Bearer TEST_FIRST");
  await expect(workspace.getByRole("alert")).toContainText("one Bearer");
  await expect(body).toHaveAttribute("data-writes", "0");
  await save("Bearer TEST_FIRST");
  await expect(body).toHaveAttribute("data-copy", "first-bearer");
  await expect(body).toContainText("Saved and copied with Bearer prefix");
  await expect(workspace.locator(".token-value code")).toHaveText("••••••••");
  await api.selectOption({ label: "Reports API" });
  await expect(format).toHaveValue("");
  await save("TEST_REPORTS");
  await expect(action(workspace, "Replace token")).toBeVisible();
  await action(workspace, "Refresh APIs").click();
  await api.selectOption({ label: "Web API" });
  await action(workspace, "Replace token").click();
  await expect(format).toHaveValue("bearer");
  await format.selectOption("raw");
  await action(workspace, "Cancel").click();
  await action(workspace, "Replace token").click();
  await expect(format).toHaveValue("bearer");
  await expect(body).toHaveAttribute("data-writes", "1");
  await format.selectOption({ label: "Copy token" });
  await save("Bearer TEST_SECOND");
  await expect(body).toHaveAttribute("data-copy", "second");
  await action(workspace, "Replace token").click();
  await body.evaluate((node) => {
    node.dataset.blocked = "yes";
  });
  await save("TEST_THIRD");
  await expect(body).toContainText("Token saved. Clipboard blocked.");
  await expect(body).toHaveAttribute("data-copy", "second");
  await expect(body).toHaveAttribute("data-writes", "3");
  await expect(body).not.toContainText("TEST_");
  await action(workspace, "Turn off copying on save").click();
  await action(workspace, "Replace token").click();
  await expect(format).toHaveValue("");
  await action(workspace, "History").click();
  await expect(workspace.getByText("COPY_OK", { exact: true })).toHaveCount(2);
  await expect(workspace.getByText("COPY_DENIED", { exact: true })).toHaveCount(1);
  await expect(body).not.toContainText("TEST_");
});

test("recent test tokens have independent controls and clearing preserves active assignments", async ({
  linked: { workspace },
}) => {
  const { api, keep, body, recent, save } = await testTokenTools(workspace);
  await keep.check();
  await save("TEST_FIRST");
  await action(workspace, "Replace token").click();
  await save("TEST_SECOND");
  await action(workspace, "Refresh APIs").click();
  await recent.getByText("Recent test tokens", { exact: true }).click();
  const picker = recent.getByRole("combobox", { name: "Recent token" });
  await expect(picker.locator("option")).toHaveText([
    "Choose a saved token",
    /^#2 · Web API/,
    /^#1 · Web API/,
  ]);
  await picker.selectOption({ index: 2 });
  await expect(recent.locator(".token-value code")).toHaveText("••••••••");
  await recent.getByRole("button", { name: "Copy with Bearer" }).click();
  await expect(body).toHaveAttribute("data-copy", "first-bearer");
  await recent.getByRole("button", { name: "Reveal" }).click();
  await expect(recent.locator(".token-value code")).toHaveText("TEST_FIRST");
  await api.selectOption({ label: "Reports API" });
  await expect(body).not.toContainText("TEST_FIRST");
  await expect(picker).toBeHidden();
  await api.selectOption({ label: "Web API" });
  await recent.getByText("Recent test tokens", { exact: true }).click();
  await action(workspace, "Clear recent tokens").click();
  await expect(keep).not.toBeChecked();
  await action(workspace, "Copy token").click();
  await expect(body).toHaveAttribute("data-copy", "second");
  await expect(body).toHaveAttribute("data-writes", "2");
});

test("recent saves can be filtered, told apart, compared and removed one by one", async ({
  linked: { workspace },
}) => {
  const { api, keep, recent, save, body } = await testTokenTools(workspace);
  const token = (roles: string[]) =>
    `e30.${Buffer.from(JSON.stringify({ roles })).toString("base64url")}.test`;
  const picker = recent.getByRole("combobox", { name: "Recent token", exact: true });
  const filter = recent.getByRole("combobox", { name: "Filter recent tokens by API" });
  const open = () => recent.getByText("Recent test tokens", { exact: true }).click();
  await keep.check();
  await save(token(["viewer", "exporter"]));
  await action(workspace, "Replace token").click();
  await save(token(["viewer"]));
  await action(workspace, "Replace token").click();
  await save(token(["viewer"]));
  await open();
  await expect(filter).toBeHidden();
  await expect(picker.locator("option")).toHaveText([
    "Choose a saved token",
    /^#3 · Web API .* latest save, same value saved again$/,
    /^#2 · Web API .* value changed$/,
    /^#1 · Web API .* first save$/,
  ]);

  await api.selectOption({ label: "Reports API" });
  await save("TEST_REPORTS");
  await open();
  await filter.selectOption({ label: "Reports API" });
  await expect(picker.locator("option")).toHaveCount(2);
  await filter.selectOption({ label: "Web API" });
  await expect(picker.locator("option")).toHaveCount(4);

  await picker.selectOption({ index: 3 });
  await recent.getByRole("button", { name: "Compare with latest save (#3)" }).click();
  const changes = recent.getByRole("region", { name: "Compared saved tokens" });
  await expect(changes).toContainText("Roles");
  await expect(changes.locator(".danger")).toContainText("exporter");
  await recent.getByRole("button", { name: "Remove from list" }).click();
  await expect(body).toContainText("Removed #1. Your API assignment is unchanged.");
  await expect(picker.locator("option")).toHaveCount(3);
  await expect(action(workspace, "Replace token")).toBeVisible();
  await expect(body).not.toContainText("TEST_REPORTS");
});

test("recent JWTs have their own expiry and full claims until the linked page changes", async ({
  linked: { workspace, site },
}) => {
  const { keep, recent, save, body } = await testTokenTools(workspace);
  const now = Math.floor(Date.now() / 1000);
  const token = (project: string, exp: number) =>
    `e30.${Buffer.from(JSON.stringify({ project, exp })).toString("base64url")}.test`;
  await keep.check();
  await save(token("OLD_PROJECT", now - 60));
  await action(workspace, "Replace token").click();
  await save(token("CURRENT_PROJECT", now + 3600));
  await recent.getByText("Recent test tokens", { exact: true }).click();
  await recent.getByRole("combobox").selectOption({ index: 2 });
  await expect(recent.locator(".token-clock")).toContainText("Expired");
  await expect(workspace.locator(".token-clock").first()).toContainText(
    "Within the token’s time window",
  );
  await recent.getByText("JWT claims", { exact: true }).click();
  await recent.getByRole("button", { name: "Show full JWT" }).click();
  await expect(recent.locator("pre").last()).toContainText("OLD_PROJECT");
  await expect(body).not.toContainText("CURRENT_PROJECT");
  await site.reload();
  await expect(workspace.getByText(/^Disconnected\. Open a new window/)).toBeVisible();
  await expect(recent).toHaveCount(0);
  await expect(body).not.toContainText("OLD_PROJECT");
  await expect(body).toHaveAttribute("data-writes", "0");
});

test("clear history resets recent tokens and copy choices without forgetting the current token", async ({
  linked: { workspace },
}) => {
  const { api, format, keep, body, recent, save } = await testTokenTools(workspace);
  await keep.check();
  await format.selectOption("raw");
  await save("TEST_SECOND");
  await expect(body).toHaveAttribute("data-copy", "second");
  await action(workspace, "History").click();
  await action(workspace, "Clear history").click();
  await expect(body).toContainText("clears recent test tokens");
  await action(workspace, "Confirm clear").click();
  await action(workspace, "Tokens").click();
  await action(workspace, "Test this tab").click();
  await api.selectOption({ label: "Web API" });
  await expect(keep).not.toBeChecked();
  await expect(recent.locator("details")).toHaveCount(0);
  await action(workspace, "Replace token").click();
  await expect(format).toHaveValue("");
  await save("TEST_REPLACED");
  await expect(action(workspace, "Replace token")).toBeVisible();
  await expect(body).toHaveAttribute("data-writes", "1");
});

for (const store of ["Session storage", "Local storage"]) {
  test(`${store} removal is previewed, cancellable and scoped to one key`, async ({
    linked: { workspace, site, unrelated },
  }) => {
    await site.evaluate(() => {
      for (const storage of [sessionStorage, localStorage]) {
        storage.setItem("qa-filter", "SYNTHETIC_VALUE");
        storage.setItem("qa-theme", "light");
      }
    });
    await unrelated.bringToFront();
    await workspace.bringToFront();
    const keys = () =>
      site.evaluate(() =>
        [sessionStorage, localStorage].map((storage) => [
          storage.getItem("qa-filter") !== null,
          storage.getItem("qa-theme") === "light",
        ]),
      );
    await action(workspace, "Storage").click();
    await expect(workspace.getByText("Demo data only")).toHaveCount(0);
    await workspace.getByLabel("Storage type").selectOption({ label: store });
    await workspace.getByLabel("Entry name").fill("qa-filter");
    await workspace.getByLabel("Expected result").selectOption({ label: "Asked to sign in" });
    await action(workspace, "Preview").click();
    await expect(workspace.getByText(new URL(site.url()).origin, { exact: true })).toBeVisible();
    await expect(workspace.locator("main")).not.toContainText("SYNTHETIC_VALUE");
    await action(workspace, "Cancel").click();
    expect(await keys()).toEqual([
      [true, true],
      [true, true],
    ]);
    await action(workspace, "Preview").click();
    await action(workspace, "Remove entry").click();
    await expect(workspace.getByText("Entry removed", { exact: true })).toBeVisible();
    expect(await keys()).toEqual([
      [store !== "Session storage", true],
      [store !== "Local storage", true],
    ]);
    await expect(action(workspace, "Record result")).toBeDisabled();
    await workspace.getByLabel("Observed result").selectOption({ label: "Error shown" });
    await action(workspace, "Record result").click();
    await expect(workspace.getByText(/Differs from the expected result/)).toBeVisible();
    await action(workspace, "Start another check").click();
    await action(workspace, "Preview").click();
    await expect(workspace.getByText("Entry missing", { exact: true })).toBeVisible();
    await expect(action(workspace, "Remove entry")).toHaveCount(0);
    await action(workspace, "History").click();
    await expect(workspace.locator("main")).not.toContainText("qa-filter");
  });
}

test("after a redirect only the missing-entry outcome choices stay available", async ({
  linked: { workspace, site },
}) => {
  await site.evaluate(() => sessionStorage.setItem("qa-report-view", "all"));
  await action(workspace, "Storage").click();
  await workspace.getByLabel("Entry name").fill("qa-report-view");
  await workspace.getByLabel("Expected result").selectOption({ label: "Asked to sign in" });
  await action(workspace, "Preview").click();
  await action(workspace, "Remove entry").click();
  await expect(workspace.getByText("Entry removed", { exact: true })).toBeVisible();
  await site.goto(new URL("/empty", site.url()).href);
  await expect(workspace.getByText(/original page disconnected/)).toBeVisible();
  await expect(workspace.locator("main")).not.toContainText("qa-report-view");
  await expect(workspace.locator("main")).not.toContainText(new URL(site.url()).host);
  await expect(action(workspace, "Start another check")).toHaveCount(0);
  await workspace.getByLabel("Observed result").selectOption({ label: "Asked to sign in" });
  await action(workspace, "Record result").click();
  await expect(workspace.getByText(/Matches the expected result/)).toBeFocused();
  await action(workspace, "Tokens").click();
  await expect(action(workspace, "Test this tab")).toHaveCount(0);
  await action(workspace, "Storage").click();
  await expect(workspace.getByText(/Matches the expected result/)).toHaveCount(0);
});

test("missing-entry observations leave the server outcome pending until independent evidence", async ({
  linked: { workspace, site },
}) => {
  await workspace.setViewportSize({ width: 440, height: 600 });
  await site.evaluate(() => sessionStorage.setItem("qa-list-view", "sample"));
  await action(workspace, "Storage").click();
  await workspace.getByLabel("Entry name").fill("qa-list-view");
  await workspace.getByLabel("Expected result").selectOption({ label: "Asked to sign in" });
  await action(workspace, "Preview").click();
  await action(workspace, "Remove entry").click();

  const server = workspace.getByText(/^Server outcome —/);
  const disclosure = workspace.getByText("Record server evidence (optional)", { exact: true });
  const evidence = workspace.getByRole("combobox", { name: "Independent QA evidence" });
  await expect(server).toHaveText("Server outcome — Pending");
  await workspace.getByLabel("Observed result").selectOption({ label: "Asked to sign in" });
  await action(workspace, "Record result").click();
  const uiMatch = workspace.getByText(/Matches the expected result/);
  await expect(uiMatch).toBeVisible();
  await expect(server).toHaveText("Server outcome — Pending");

  await disclosure.click();
  await expect(evidence).toBeInViewport();
  await evidence.selectOption({ label: "Evidence only after recovery" });
  await expect(server).toHaveText("Server outcome — Pending");
  await evidence.selectOption({ label: "Data released before recovery" });
  await expect(server).toHaveText("Server outcome — Data released before recovery");
  await expect(workspace.getByText(/differs from the expected denial/)).toBeVisible();
  await expect(uiMatch).toBeVisible();

  await site.goto(new URL("/empty", site.url()).href);
  await expect(workspace.getByText(/original page disconnected/)).toBeVisible();
  await expect(workspace.locator("main")).not.toContainText("qa-list-view");
  await expect(workspace.locator("main input, main textarea")).toHaveCount(0);
  await expect(server).toHaveText("Server outcome — Data released before recovery");
  await disclosure.click();
  await evidence.selectOption({ label: "Data withheld before recovery" });
  await expect(server).toHaveText("Server outcome — Data withheld before recovery");
  await expect(workspace.getByText(/matches the expected denial/)).toBeVisible();
  await evidence.selectOption({ label: "No evidence or unclear" });
  await expect(server).toHaveText("Server outcome — Pending");
  await expect(uiMatch).toBeVisible();
});

// Fixture responses belong to the local page. The extension must never generate a request.
async function useFeature(site: Page, api: string, code: number) {
  const path = `/api/${api}/qa-check-${code}`;
  await site.route(
    new URL(path, site.url()).href,
    (route) => route.fulfill({ status: code, body: "LOCAL_FIXTURE_BODY" }),
    { times: 1 },
  );
  await site.evaluate(async (path) => {
    const response = await fetch(path);
    await response.text();
  }, path);
  await site.waitForFunction(
    (path) => performance.getEntriesByName(new URL(path, location.href).href).length > 0,
    path,
  );
}

test("site checks compare actions only on the linked tab and leave authorization pending", async ({
  linked: { workspace, site, unrelated },
}) => {
  await workspace.setViewportSize({ width: 440, height: 600 });
  await action(workspace, "QA site checks").click();
  const pick = (name: string) => workspace.getByRole("combobox", { name, exact: true });
  await pick("Check").selectOption({ label: "Session expiry" });
  await pick("API").selectOption({ label: "Reports API" });
  await useFeature(site, "reports", 202);
  await action(workspace, "Start baseline").click();
  await expect(action(workspace, "Check baseline")).toBeVisible();
  await useFeature(site, "reports", 200);
  await useFeature(site, "web", 201);
  await unrelated.bringToFront();
  await useFeature(unrelated, "reports", 404);
  await workspace.bringToFront();
  await action(workspace, "Check baseline").click();
  await expect(workspace.locator(".check-round")).toContainText("HTTP 200");
  await useFeature(site, "reports", 203);
  await action(workspace, "Start comparison").click();
  await expect(action(workspace, "Check result")).toBeVisible();
  await useFeature(site, "reports", 401);
  await action(workspace, "Check result").click();
  await expect(workspace.locator(".check-round .check-status p")).toHaveText([
    "HTTP 200",
    "HTTP 401",
  ]);
  await expect(workspace.getByText(/changed from HTTP 200 to HTTP 401/)).toBeVisible();
  await expect(workspace.getByText("Server outcome — Pending")).toBeVisible();
  await expect(workspace.locator("main")).not.toContainText(
    /LOCAL_FIXTURE_BODY|qa-check-|HTTP (202|203|404|201)/,
  );
  await workspace.getByText("Record server evidence (optional)").click();
  await workspace
    .getByLabel("Independent QA evidence")
    .selectOption({ label: "Evidence only after recovery" });
  await expect(workspace.getByText("Server outcome — Pending")).toBeVisible();
  await action(workspace, "History").click();
  await expect(workspace.locator("main")).not.toContainText(
    /LOCAL_FIXTURE_BODY|qa-check-|HTTP 401|HTTP 200/,
  );
  await action(workspace, "Tokens").click();
  await action(workspace, "QA site checks").click();
  await expect(workspace.locator(".check-round")).toHaveCount(0);
});

test("shared session checks keep two API groups independent and flag multiple calls", async ({
  linked: { workspace, site },
}) => {
  await action(workspace, "QA site checks").click();
  const pick = (name: string) => workspace.getByRole("combobox", { name, exact: true });
  await pick("Check").selectOption({ label: "Shared sessions" });
  await pick("API").selectOption({ label: "Web API" });
  await pick("Second API").selectOption({ label: "Web API" });
  await expect(action(workspace, "Start baseline")).toBeDisabled();
  await pick("Second API").selectOption({ label: "Management API" });
  await action(workspace, "Start baseline").click();
  await expect(action(workspace, "Check baseline")).toBeVisible();
  await useFeature(site, "management", 200);
  await useFeature(site, "web", 200);
  await action(workspace, "Check baseline").click();
  await action(workspace, "Start comparison").click();
  await expect(action(workspace, "Check result")).toBeVisible();
  await useFeature(site, "management", 403);
  await useFeature(site, "web", 401);
  await useFeature(site, "web", 200);
  await action(workspace, "Check result").click();
  await expect(workspace.locator(".check-round").last().locator(".check-status p")).toHaveText([
    "HTTP 401 → HTTP 200",
    "HTTP 403",
  ]);
  await expect(workspace.getByText(/Web API · Inconclusive/)).toBeVisible();
  await expect(
    workspace.getByText(/Management API · The observed status changed from HTTP 200 to HTTP 403/),
  ).toBeVisible();
  await action(workspace, "Start over").click();
  await expect(workspace.locator(".check-status")).toHaveCount(0);
});

test("empty measurements require a retry, storage uses the separate preview and navigation clears activity", async ({
  linked: { workspace, site },
}) => {
  await workspace.setViewportSize({ width: 320, height: 480 });
  await action(workspace, "QA site checks").click();
  const choose = workspace.getByRole("combobox", { name: "Check", exact: true });
  await choose.selectOption({ label: "Missing storage entry" });
  await expect(action(workspace, "Start baseline")).toHaveCount(0);
  await action(workspace, "Open Storage").click();
  await expect(action(workspace, "Preview")).toBeDisabled();
  await action(workspace, "Tokens").click();
  await action(workspace, "QA site checks").click();
  for (const name of [
    "Session recovery",
    "Cookie lifetime",
    "Invalid session state",
    "Access denied",
  ]) {
    await choose.selectOption({ label: name });
    await expect(action(workspace, "Start baseline")).toBeEnabled();
    expect(
      await workspace.locator("main").evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
  }
  await action(workspace, "Start baseline").click();
  await action(workspace, "Check baseline").click();
  await expect(workspace.getByText(/No new requests visible/)).toBeVisible();
  await expect(action(workspace, "Start comparison")).toHaveCount(0);
  await action(workspace, "Retry baseline").click();
  await expect(action(workspace, "Check baseline")).toBeVisible();
  await site.reload();
  await expect(workspace.getByText("The original page disconnected")).toBeVisible();
  await expect(workspace.locator("main")).not.toContainText(new URL(site.url()).host);
  await expect(workspace.getByText("Server outcome — Pending")).toBeVisible();
  await expect(action(workspace, "Check baseline")).toHaveCount(0);
});

test("restricted-role checks compare the visible outcome independently of the server decision", async ({
  linked: { workspace, site },
}) => {
  await action(workspace, "QA site checks").click();
  await workspace
    .getByRole("combobox", { name: "Check", exact: true })
    .selectOption({ label: "Access denied" });
  await workspace
    .getByRole("combobox", { name: "API", exact: true })
    .selectOption({ label: "Reports API" });
  await expect(workspace.getByLabel(/Planned deadline/)).toHaveCount(0);
  await action(workspace, "Start baseline").click();
  await expect(action(workspace, "Check baseline")).toBeVisible();
  await useFeature(site, "reports", 200);
  await action(workspace, "Check baseline").click();
  await workspace.getByLabel("Expected app behavior").selectOption({ label: "Access denied" });
  await action(workspace, "Start comparison").click();
  await expect(action(workspace, "Check result")).toBeVisible();
  await useFeature(site, "reports", 403);
  await action(workspace, "Check result").click();
  await workspace.getByLabel("Observed app behavior").selectOption({ label: "Access denied" });
  await expect(workspace.getByText("The screen matched your expectation.")).toBeVisible();
  await expect(workspace.getByText("Server outcome — Pending")).toBeVisible();
  await workspace.getByText("Record server evidence (optional)").click();
  await workspace
    .getByLabel("Independent QA evidence")
    .selectOption({ label: "Data released to restricted role" });
  await expect(workspace.getByText(/Your evidence differs from the expected denial/)).toBeVisible();
  await expect(workspace.getByText("The screen matched your expectation.")).toBeVisible();
  await action(workspace, "Start over").click();
  await expect(workspace.getByText(/Your evidence differs/)).toHaveCount(0);
});

test("a missed deadline and an empty comparison are inconclusive even with an expected sign-in prompt", async ({
  linked: { workspace, site },
}) => {
  await action(workspace, "QA site checks").click();
  await workspace
    .getByRole("combobox", { name: "Check", exact: true })
    .selectOption({ label: "Cookie lifetime" });
  await workspace
    .getByRole("combobox", { name: "API", exact: true })
    .selectOption({ label: "Web API" });
  await workspace.getByLabel(/Planned deadline/).fill("2001-01-02T03:04:05");
  await action(workspace, "Start baseline").click();
  await expect(action(workspace, "Check baseline")).toBeVisible();
  await useFeature(site, "web", 200);
  await action(workspace, "Check baseline").click();
  await workspace.getByLabel("Expected app behavior").selectOption({ label: "Asked to sign in" });
  await action(workspace, "Start comparison").click();
  await action(workspace, "Check result").click();
  await expect(workspace.getByText(/Timing inconclusive/)).toBeVisible();
  await expect(workspace.getByText(/Web API · Inconclusive/)).toBeVisible();
  await workspace.getByLabel("Observed app behavior").selectOption({ label: "Asked to sign in" });
  await expect(workspace.getByText("Server outcome — Pending")).toBeVisible();
  await expect(workspace.getByText("The screen matched your expectation.")).toBeVisible();
});
