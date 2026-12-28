import { expect } from "@playwright/test";
import { action, scenarioTest as test } from "../scenario-runner";

test("QA-02 offline package projects A5 and replaces with A6 twice", async ({ app }) => {
  // A controlled adapter on this test page only. No added host grants.
  await app.addInitScript(() => {
    let count = 0;
    Object.defineProperty(chrome.tabs, "query", {
      value: async () => [{ id: 1, windowId: 1, url: "https://site.test/" }],
    });
    Object.defineProperty(chrome.scripting, "executeScript", {
      value: async (call: { args?: { stop?: boolean }[] }) => {
        const frame = { frameId: 0, documentId: "doc" };
        if (!call.args) return [{ ...frame, result: true }];
        if (call.args[0]?.stop) return [];
        count++;
        return [
          {
            ...frame,
            result: {
              epoch: "e".repeat(32),
              partial: false,
              groups: ["Web", "Management", "Reports"].map((rule, index) => ({
                id: String(index + 1).repeat(32),
                ordinal: index + 1,
                last: 5,
                rule,
                version: "",
                origin: "https://site.test",
                path: `/api/${rule.toLowerCase()}`,
                count: index !== 0 ? 1 : count === 1 ? 2 : 3,
              })),
            },
          },
        ];
      },
    });
  });
  await app.reload();
  for (const [index, count] of [2, 3, 3].entries()) {
    if (index) await action(app, "Refresh APIs").click();
    const rows = app.locator(".api-item");
    await expect(rows.locator("strong")).toHaveText(["Web API", "Management API", "Reports API"]);
    await expect(rows.locator(".badge")).toHaveText(Array(3).fill("Unassigned"));
    await expect(rows.locator(".small")).toHaveText(
      [count, 1, 1].map((n) => `Detected · Known prefix · ${n} request${n === 1 ? "" : "s"}`),
    );
    await expect(app.locator(".token-card")).toHaveCount(0);
  }
});
