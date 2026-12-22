import { verifyBoundary, verifySteps } from "../clock-boundary";
import { scenarioTest as test } from "../scenario-runner";

test("QA-16 exact expiry boundary in the offline package", async ({ app }) => verifyBoundary(app));
test("QA-09 boundary controls and reset in the offline package", async ({ app }) =>
  verifySteps(app));
