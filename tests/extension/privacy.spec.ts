import { expect } from "@playwright/test";
import { canaries, countMarkers } from "../../scripts/privacy";
import { action, scenarioTest as test } from "../scenario-runner";

test("QA-35 keeps synthetic inputs out of the report, errors, storage and network", async ({
  app,
}) => {
  const payload = Buffer.from(JSON.stringify({ iat: 5, exp: 65, sub: canaries.jwt })).toString(
    "base64url",
  );
  const sample = `e30.${payload}.${canaries.token}`;
  let hits = 0;
  let requests = 0;
  const inspect = (text: string) => {
    hits += countMarkers(text, [payload, sample]);
  };
  app.on("pageerror", (error) => inspect(error.message));
  app.on("console", (message) => inspect(message.text()));
  app.on("websocket", () => requests++);
  app.on("request", (request) => {
    if (request.url() !== new URL("icons/lab-32.png", app.url()).href) requests++;
  });
  const persisted = () =>
    app.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
      (await caches.keys()).length,
      document.cookie.length,
    ]);
  expect(await persisted()).toEqual([0, 0, 0, 0, 0]);
  await app.evaluate(({ url, path, clipboard }) => {
    history.replaceState(null, "", `?v=${url}#${path}`);
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new Error(clipboard);
        },
      },
    });
  }, canaries);
  await action(app, "Add service alias").click();
  await app.getByLabel("Service alias").fill(canaries.alias);
  await action(app, "Save alias").click();
  await action(app, "Add token").click();
  const field = app.getByLabel("Test token", { exact: true });
  await field.fill(canaries.form);
  await action(app, "Cancel").click();
  await action(app, "Assign test token").click();
  await field.fill(`Bearer Bearer ${canaries.rejected}`);
  await action(app, "Assign").click();
  expect((await field.inputValue()).length).toBe(0);
  await field.fill(sample);
  await action(app, "Assign").click();
  await action(app, "Copy token").click();
  await expect(app.getByRole("status")).toContainText("Clipboard blocked");
  inspect((await app.content()).replaceAll(canaries.alias, ""));
  await action(app, "Simulator").click();
  await action(app, "At exp").click();
  await action(app, "Preview JSON").click();
  inspect(await app.content());
  await action(app, "Export").click();
  await action(app, "Preview AI prompt").click();
  inspect(await app.content());
  await action(app, "History").click();
  inspect(await app.content());
  await action(app, "Clear session").click();
  await action(app, "Continue").click();
  inspect(await app.content());
  expect(await persisted()).toEqual([0, 0, 0, 0, 0]);
  expect(countMarkers(JSON.stringify({ foreign: canaries.extra }))).toBe(1);
  expect({ requests, hits }).toEqual({ requests: 0, hits: 0 });
});
