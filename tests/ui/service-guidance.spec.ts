import { expect } from "@playwright/test";
import { action, scenarioTest as test } from "../scenario-runner";

test("service guidance opens from the keyboard and explains manual assignment", async ({ app }) => {
  const list = app.locator("#api-list");
  await expect(list.getByText(/request metadata only/)).toBeVisible();
  const help = list.locator("details").filter({ hasText: "How detection works" });
  const summary = help.locator("summary");
  const candidate = help.getByText("Candidate", { exact: true });
  await expect(candidate).toBeHidden();
  await summary.press("Enter");
  await expect(candidate).toBeVisible();
  for (const label of [
    "Known prefix",
    "Refresh APIs",
    "Pause",
    "Resume",
    "Stop",
    "Assign test token",
  ]) {
    await expect(help.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(help).toContainText("without renewing any tokens");
  await expect(help).toContainText("Clear all services and token assignments");
  await summary.press("Space");
  await expect(candidate).toBeHidden();

  await action(app, "Add service alias").click();
  await app.getByLabel("Service alias").fill("Sample API");
  await action(app, "Save alias").click();
  const assign = action(app, "Assign test token");
  await expect(assign).toHaveAttribute("title", /Nothing is sent to the service/);
  await assign.press("Enter");
  await expect(app.getByRole("checkbox", { name: "Sample API" })).toBeChecked();
});

test("alias buttons line up with the input when adding and renaming", async ({ app }) => {
  const input = app.getByLabel("Service alias");
  async function linedUp() {
    const field = await input.boundingBox();
    for (const name of ["Save alias", "Cancel"]) {
      const button = await action(app, name).boundingBox();
      if (!field || !button) throw new Error("Missing alias form");
      expect(Math.abs(button.y - field.y), `${name} top`).toBeLessThan(1);
      expect(Math.abs(button.height - field.height), `${name} height`).toBeLessThan(1);
    }
  }
  await action(app, "Add service alias").click();
  await linedUp();
  await input.fill("Sample API");
  await action(app, "Save alias").click();
  await action(app, "Rename").click();
  await linedUp();
});
