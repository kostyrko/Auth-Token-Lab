import { expect } from "@playwright/test";
import { action, scenarioTest as test } from "../scenario-runner";

for (const width of [320, 440]) {
  test(`QA-34 ${width}px, larger text, keyboard and scroll reachability`, async ({ app }) => {
    await app.setViewportSize({ width, height: 480 });
    await app.addStyleTag({
      content: ":root {font-size:17px} button,input,select{font-size:16px}",
    });
    await action(app, "Demo").focus();
    await app.keyboard.press("Tab");
    await expect(action(app, "Settings")).toBeFocused();
    await app.keyboard.press("Enter");
    await app.keyboard.press("Escape");
    await expect(action(app, "Settings")).toBeFocused();
    await app.keyboard.press("Shift+Tab");
    await app.keyboard.press("Enter");
    await action(app, "Continue").click();
    await app.getByLabel("Active test session").selectOption("B");
    await expect(action(app, "Session B")).toHaveAttribute("aria-expanded", "true");
    await action(app, "3 APIs").click();
    await expect(app.locator("#api-list")).toBeFocused();
    for (const theme of ["light", "dark"] as const) {
      await app.emulateMedia({ colorScheme: theme });
      for (const name of [
        "Tokens",
        "Storage",
        "History",
        "Simulator",
        "Export",
        "Compare",
        "Inject",
        "Generate tests",
        "Settings",
      ]) {
        await action(app, name).click();
        const bounds = await app.evaluate(() => {
          const main = document.querySelector("main");
          const footer = document.querySelector("footer");
          if (!main || !footer) return false;
          main.scrollTop = main.scrollHeight;
          return (
            main.scrollWidth <= main.clientWidth &&
            document.body.scrollWidth <= innerWidth &&
            footer.getBoundingClientRect().bottom <= innerHeight + 1 &&
            main.clientHeight > 50 &&
            main.scrollHeight - main.clientHeight - main.scrollTop <= 1
          );
        });
        expect(bounds, theme + name).toBe(true);
      }
    }
    await action(app, "Exit Demo").click();
    await action(app, "Continue").click();
    await action(app, "Add service alias").click();
    await app.getByLabel("Service alias").fill("A".repeat(48));
    await action(app, "Save alias").click();
    expect(await app.locator("main").evaluate((m) => m.scrollWidth <= m.clientWidth)).toBe(true);
  });
}
