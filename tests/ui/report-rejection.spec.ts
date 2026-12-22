import { expect } from "@playwright/test";
import { canaries, countMarkers } from "../../scripts/privacy";
import { action, scenarioTest as test } from "../scenario-runner";

for (const field of ["root", "nested", "version"]) {
  test(`QA-13 rejects ${field} corruption at the report boundary`, async ({ app }) => {
    await action(app, "Simulator").click();
    await action(app, "At exp").click();
    // Alter only the test page's cloned handoff between Simulator and Export.
    await app.evaluate(
      ({ field, marker }) => {
        const clone = structuredClone;
        window.structuredClone = (value, options) => {
          const result = clone(value, options);
          const output = result as {
            scenario?: Record<string, unknown>;
            version?: number;
            foreign?: string;
          };
          if (output?.scenario && output?.version === 1) {
            if (field === "version") output.version = 2;
            else (field === "nested" ? output.scenario : output).foreign = marker;
          }
          return result;
        };
      },
      { field, marker: canaries.exception },
    );
    await action(app, "Export").click();
    await expect(app.locator("main")).toHaveText(
      field === "version" ? "UNSUPPORTED_VERSION" : "UNKNOWN_FIELD",
    );
    await expect(action(app, "Preview JSON")).toHaveCount(0);
    expect(countMarkers(await app.content())).toBe(0);
  });
}
