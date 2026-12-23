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
