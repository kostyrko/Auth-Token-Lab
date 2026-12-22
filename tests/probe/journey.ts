// Hands-on QA-07 and QA-36. Use only after approval to overwrite the clipboard.
import { realpathSync } from "node:fs";
import { chromium } from "@playwright/test";
import { startFixtures } from "../fixtures/server.ts";

const directory = realpathSync("dist");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: false,
  args: [`--load-extension=${directory}`, `--disable-extensions-except=${directory}`],
});
try {
  const fixtures = await startFixtures(() => {});
  try {
    const manager = context.pages()[0];
    if (!manager) throw new Error("Missing test window");
    await manager.goto("chrome://extensions/");
    const item = manager.locator("extensions-item").filter({ hasText: "Auth Token Lab" });
    await item.getByRole("button", { name: "Details" }).click();
    const pin = manager
      .locator("extensions-detail-view")
      .locator("#pin-to-toolbar, #pin-to-toolbar-toggle, #pin-to-toolbar-container cr-toggle");
    if ((await pin.count()) && (await pin.first().getAttribute("aria-pressed")) !== "true")
      await pin.first().click();
    const page = await context.newPage();
    for (const variant of ["a", "b"] as const) {
      await page.goto(`${fixtures.origins.O1}/${variant}`);
      await page.locator("#status[data-state=ready]").waitFor();
      await page.evaluate((variant) => {
        const field = document.createElement("input");
        field.type = "password";
        field.autocomplete = "off";
        field.setAttribute("aria-label", "Verify sample");
        const result = document.createElement("output");
        const advance = document.createElement("button");
        advance.textContent = "Reopen verified";
        advance.disabled = true;
        const test = document.createElement("div");
        test.append(field, result, advance);
        document.body.prepend(test);
        field.addEventListener("paste", (e) => {
          e.preventDefault();
          const expected = variant === "a" ? "TEST_A" : "Bearer TEST_B";
          const ok = e.clipboardData?.getData("text") === expected;
          result.textContent = ok ? "Match" : "Mismatch";
          advance.disabled = !ok;
        });
        advance.onclick = () => {
          if (!advance.disabled) test.dataset.done = "yes";
        };
      }, variant);
      console.log(
        variant,
        "ready. Assign the first API, copy, paste, reopen and check cleared state.",
      );
      await page.locator("[data-done=yes]").waitFor({ timeout: 300000 });
      console.log(variant, "destination matched and reopen acknowledged");
    }
  } finally {
    await fixtures.close();
  }
} finally {
  await context.close();
}
