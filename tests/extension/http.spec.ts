import { expect } from "@playwright/test";
import { action, readScenario, scenarioTest as test } from "../scenario-runner";

test("QA-30 distinguishes an unexplained 403 from an explicit scope signal offline", async ({
  app,
}) => {
  await action(app, "Simulator").click();
  await action(app, "HTTP").click();
  for (const [preset, outcome, events] of [
    ["DENIED_403", "FORBIDDEN_UNKNOWN", ["HTTP_403"]],
    ["DENIED_SCOPE", "INSUFFICIENT_SCOPE", ["HTTP_403", "INSUFFICIENT_SCOPE"]],
  ] as const) {
    await app.getByRole("combobox", { name: "HTTP scenario" }).selectOption(preset);
    await action(app, "Run sequence").click();
    await expect(app.getByTestId("simulation-outcome")).toHaveText(outcome);
    await action(app, "Preview JSON").click();
    expect(await readScenario(app)).toMatchObject({
      events,
      outcome,
      scenario: { kind: "HTTP", input: { preset } },
      serverEvidence: "NOT_OBSERVED",
    });
  }
});
