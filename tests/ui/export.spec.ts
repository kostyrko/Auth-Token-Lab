import { expect } from "@playwright/test";
import { action, scenarioTest as test } from "../scenario-runner";

test("QA-33 only confirms the exact preview once, with a separate user action", async ({ app }) => {
  const requests: string[] = [];
  app.on("request", (r) => requests.push(r.resourceType()));
  await app.evaluate(() => {
    const state = document.documentElement.dataset;
    state.writes = "0";
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(text: string) {
          state.writes = String(Number(state.writes) + 1);
          state.matched = String(
            text === document.querySelector('[data-testid="export-preview"]')?.textContent,
          );
        },
      },
    });
  });
  const doc = app.locator("html");
  const shown = app.getByTestId("export-preview");
  await action(app, "Export").click();
  await expect(app.getByText("Run a simulation first")).toBeVisible();
  await action(app, "Open simulator").click();
  await action(app, "At exp").click();
  await action(app, "Export").click();
  await action(app, "Preview JSON").click();
  expect(JSON.parse(await shown.innerText())).toMatchObject({
    attempt: 1,
    outcome: "EXPIRED",
    verdict: "PASS",
  });
  const stale = await action(app, "Copy JSON").elementHandle();
  await action(app, "Simulator").click();
  await app.getByRole("combobox", { name: "Expected outcome" }).selectOption("IN_WINDOW");
  await action(app, "Evaluate").click();
  await action(app, "Export").click();
  await action(app, "Preview JSON").click();
  expect(JSON.parse(await shown.innerText())).toMatchObject({
    attempt: 2,
    verdict: "FAIL",
    scenario: { expectedSource: "USER" },
  });
  await stale?.evaluate((node) => (node as HTMLButtonElement).click());
  await action(app, "Cancel").click();
  await expect(shown).toHaveCount(0);
  await expect(doc).toHaveAttribute("data-writes", "0");
  await action(app, "Preview AI prompt").click();
  await expect(shown).toContainText("Expected IN_WINDOW from USER. Simulator outcome EXPIRED.");
  await expect(doc).toHaveAttribute("data-writes", "0");
  await action(app, "Copy prompt").evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expect(doc).toHaveAttribute("data-writes", "1");
  await expect(doc).toHaveAttribute("data-matched", "true");
  await expect(shown).toHaveCount(0);
  await action(app, "Preview JSON").click();
  await action(app, "Copy JSON").click();
  await expect(doc).toHaveAttribute("data-writes", "2");
  await expect(doc).toHaveAttribute("data-matched", "true");
  expect(requests).toEqual([]);
});

test("QA-33 requires a new preview at the consent deadline or after tampering", async ({ app }) => {
  await app.evaluate(() => {
    let time = Date.now();
    Date.now = () => time;
    document.addEventListener("deadline", () => {
      time += 60_000;
    });
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText() {
          document.documentElement.dataset.called = "true";
        },
      },
    });
  });
  await action(app, "Simulator").click();
  await action(app, "At exp").click();
  await action(app, "Export").click();
  for (const change of ["time", "text"]) {
    await action(app, "Preview JSON").click();
    await action(app, "Copy JSON").evaluate((button, change) => {
      if (change === "time") document.dispatchEvent(new Event("deadline"));
      else {
        const node = document.querySelector('[data-testid="export-preview"]');
        if (node) node.textContent = "QA33_MARKER";
      }
      (button as HTMLButtonElement).click();
    }, change);
    await expect(app.getByTestId("export-preview")).toHaveCount(0);
    await expect(app.getByText(/Preview expired/).first()).toBeVisible();
    await expect(app.locator("html")).not.toHaveAttribute("data-called", "true");
  }
});

test("QA-33 a late clipboard result cannot dismiss another attempt", async ({ app }) => {
  await app.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: () =>
          new Promise<void>((resolve) => {
            document.addEventListener("complete-copy", () => resolve(), { once: true });
          }),
      },
    });
  });
  await action(app, "Simulator").click();
  await action(app, "At exp").click();
  await action(app, "Export").click();
  await action(app, "Preview JSON").click();
  await action(app, "Copy JSON").click();
  await expect(app.getByText("Copying…")).toBeVisible();
  await action(app, "Simulator").click();
  await action(app, "exp − 1s").click();
  await action(app, "Export").click();
  await action(app, "Preview AI prompt").click();
  await app.evaluate(() => document.dispatchEvent(new Event("complete-copy")));
  const shown = app.getByTestId("export-preview");
  await expect(shown).toContainText("Evaluate at 59 s.");
  await expect(app.getByText("Copied", { exact: true })).toHaveCount(0);
  await shown.press("Escape");
  await expect(shown).toHaveCount(0);
});
