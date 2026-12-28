import { expect, type Page } from "@playwright/test";
import { action, scenarioTest as test } from "../scenario-runner";

async function install(page: Page, mode = "ok") {
  await page.addInitScript((mode) => {
    let reads = 0;
    const event = { addListener() {}, removeListener() {} };
    const target = { documentId: "doc", frameId: 0 };
    const scripting = {
      async executeScript({ args }: { args?: { stop?: boolean }[] }) {
        if (!args) {
          if (mode === "denied") throw Error("PRIVATE");
          return [{ ...target, result: true }];
        }
        if (args[0]?.stop) return [];
        if (mode === "failed") throw Error("PRIVATE");
        reads++;
        if (mode === "slow") await new Promise((resolve) => setTimeout(resolve, 2200));
        if (mode === "reload") {
          target.documentId = "new";
          return [
            {
              frameId: 0,
              documentId: "doc",
              result: { epoch: "e".repeat(32), partial: false, groups: [] },
            },
          ];
        }
        const groups = [
          {
            id: "1".repeat(32),
            ordinal: 1,
            last: 5,
            count: reads === 1 ? 2 : 3,
            rule: "Web",
            version: "",
            origin: "https://site.test",
            path: "/api/web",
          },
          {
            id: "2".repeat(32),
            ordinal: 2,
            last: 5,
            count: 1,
            rule: "Management",
            version: "",
            origin: "https://site.test",
            path: "/api/management",
          },
        ];
        if (reads > 1) groups.reverse();
        return [
          {
            ...target,
            result: {
              epoch: (reads < 4 ? "c" : "d").repeat(32),
              partial: reads >= 4,
              groups: mode === "empty" ? [] : groups,
            },
          },
        ];
      },
    };
    Object.assign(window, {
      chrome: {
        scripting,
        tabs: {
          onActivated: event,
          onUpdated: event,
          onReplaced: event,
          onRemoved: event,
          query: async () => [{ id: 1, windowId: 1, url: "https://site.test/PRIVATE" }],
        },
      },
    });
  }, mode);
  await page.reload();
}

test("QA-05 drops a replaced document and rejects any later assignment", async ({ app }) => {
  await install(app, "reload");
  await expect(app.getByText(/Document changed|Detection stopped/)).toBeVisible();
  await expect(action(app, "Add token")).toBeDisabled();
  await expect(action(app, "Refresh APIs")).toHaveCount(0);
});
test("QA-17 timeout, pause and terminal stop invalidate slow replies", async ({ app }) => {
  await install(app, "slow");
  await expect(app.getByText("Timeout", { exact: true })).toBeVisible();
  await action(app, "Retry").click();
  await action(app, "Pause").click();
  await expect(action(app, "Resume")).toBeEnabled();
  await action(app, "Resume").click();
  await action(app, "Stop").click();
  await app.waitForTimeout(2300);
  await expect(app.locator(".api-item")).toHaveCount(0);
  await expect(app.getByText(/Detection stopped/)).toBeVisible();
});

test("Pause prevents dropped assignments and Stop asks before deleting samples", async ({
  app,
}) => {
  await install(app);
  await action(app, "Assign test token").first().click();
  await app.getByLabel("Test token", { exact: true }).fill("TEST_A");
  await action(app, "Assign").click();
  await expect(action(app, "Reveal")).toBeVisible();
  await action(app, "Pause").click();
  await expect(action(app, "Add token")).toBeDisabled();
  await action(app, "Separate window").click();
  await expect(app.getByRole("dialog")).toContainText("cancel and choose Resume first");
  await action(app, "Cancel").click();
  await expect(action(app, "Assign test token")).toBeDisabled();
  await app.getByText("Used by", { exact: true }).click();
  await expect(action(app, "Change Web API")).toBeDisabled();
  await expect(action(app, "Inspect token")).toBeEnabled();
  await action(app, "Resume").click();
  await expect(action(app, "Add token")).toBeEnabled();
  await action(app, "Separate window").click();
  await expect(app.getByRole("dialog")).toContainText("stays linked to this tab");
  await action(app, "Cancel").click();
  await action(app, "Stop").click();
  await expect(app.getByRole("dialog")).toContainText("clear assigned tokens");
  await action(app, "Cancel").click();
  await expect(action(app, "Reveal")).toBeVisible();
  await action(app, "Stop").click();
  await action(app, "Continue").click();
  await expect(action(app, "Reveal")).toHaveCount(0);
  await expect(app.locator(".api-item")).toHaveCount(0);
});

test("QA-18 preserves aliases by identity and clears them across epochs", async ({ app }) => {
  await install(app);
  const items = app.locator(".api-item");
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText("2 requests");
  await items.first().getByRole("button", { name: "Rename" }).click();
  await app.getByLabel("Service alias").fill("Personal alias");
  await action(app, "Save alias").click();
  await action(app, "Refresh APIs").click();
  await expect(items.last()).toContainText("Personal alias");
  await expect(items.last()).toContainText("3 requests");
  await action(app, "Pause").click();
  await expect(action(app, "Refresh APIs")).toBeDisabled();
  await action(app, "Resume").click();
  await expect(items.last()).toContainText("3 requests");
  await action(app, "Refresh APIs").click();
  await expect(app.getByText("Reassign required")).toBeVisible();
  await expect(app.getByText(/Partial results/)).toBeVisible();
  await expect(items.last()).toContainText("Web API");
  await action(app, "Stop").click();
  await expect(items).toHaveCount(0);
  await expect(action(app, "Refresh APIs")).toHaveCount(0);
  await action(app, "Clear session").click();
  await action(app, "Continue").click();
  await expect(app.getByText(/Detection stopped/)).toBeVisible();
});
for (const [mode, label] of [
  ["failed", "Read failed"],
  ["denied", "Access denied"],
  ["empty", "No observations in this document"],
] as const) {
  test(`QA-04 ${mode} keeps manual entry available`, async ({ app }) => {
    await install(app, mode);
    await expect(app.getByText(label)).toBeVisible();
    await expect(app.locator("body")).not.toContainText("PRIVATE");
    await action(app, "Add service alias").click();
    await app.getByLabel("Service alias").fill("Manual API");
    await action(app, "Save alias").click();
    await expect(app.getByText("Manual API", { exact: true })).toBeVisible();
  });
}
