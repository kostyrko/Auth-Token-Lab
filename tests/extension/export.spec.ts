import { expect } from "@playwright/test";
import { action, scenarioTest as test } from "../scenario-runner";

test("QA-33 handles a denied HTTP prompt copy offline without claiming success", async ({
  app,
}) => {
  await app.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText() {
          document.documentElement.dataset.tried = "true";
          throw new Error("QA33_MARKER");
        },
      },
    });
  });
  await action(app, "Simulator").click();
  await action(app, "HTTP").click();
  await app.getByRole("combobox", { name: "HTTP scenario" }).selectOption("REFRESH_OK");
  await app.getByRole("combobox", { name: "Expected outcome" }).selectOption("");
  await action(app, "Run sequence").click();
  await action(app, "Export").click();
  await action(app, "Preview AI prompt").click();
  const shown = app.getByTestId("export-preview");
  await expect(shown).toContainText("HTTP_401, REFRESH_200, RETRY_200");
  await expect(shown).toContainText("No expectation.");
  await expect(shown).not.toContainText("PASS");
  await expect(app.locator("html")).not.toHaveAttribute("data-tried", "true");
  await action(app, "Copy prompt").click();
  await expect(app.locator("html")).toHaveAttribute("data-tried", "true");
  await expect(app.getByText(/Clipboard blocked/).first()).toBeVisible();
  await expect(app.locator("body")).not.toContainText(/QA33_MARKER|Copied/);
  await expect(shown).toHaveCount(0);
});
