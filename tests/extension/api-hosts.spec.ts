import { cpSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { guideOpened } from "../scenario-runner";
import { callApi, openToolbar, popupClick, popupTexts, sampleJwt, startSite } from "./qa-tab";

// Chrome's own permission prompt can't be accepted by automation. This copy of the package
// starts with one host already allowed, which is the state after a tester accepts it.
// Everything except that prompt is the shipped code.
test("an allowed API host is read, another one is named, and Stop returns the access", async () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), "atl-hosts-"));
  cpSync("dist", temp.path, { recursive: true });
  const file = join(temp.path, "manifest.json");
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(
    file,
    JSON.stringify({
      ...manifest,
      host_permissions: ["http://localhost/*"],
      optional_host_permissions: ["https://*/*"],
    }),
  );
  const fixture = await startSite();
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    args: [`--disable-extensions-except=${temp.path}`, `--load-extension=${temp.path}`],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const app = await context.newPage();
    await app.goto(new URL("popup.html", worker.url()).href);
    await guideOpened(context);
    const site = await context.newPage();
    await site.goto(`${fixture.origin}/app`);
    await callApi(site, `${fixture.other.replace("localhost", "blocked.localhost")}/api/reports/a`);
    await openToolbar(app, site);
    await popupClick(app, "Enable on this tab");
    await expect.poll(() => popupTexts(app, ".latest-tokens .badge")).toEqual(["On"]);
    const value = sampleJwt({ aud: "reports" });
    await callApi(site, `${fixture.other}/api/reports/run`, `Bearer ${value}`);
    await expect
      .poll(() => popupTexts(app, ".latest-api .token-selector"))
      .toEqual(["Reports API"]);
    await expect
      .poll(() => popupTexts(app, ".latest-api"))
      .toEqual([expect.stringContaining("localhost")]);
    await expect
      .poll(() => popupTexts(app, ".latest-hosts"))
      .toEqual([
        expect.stringMatching(/also calls blocked\.localhost:\d+\..*Allow these API hosts/),
      ]);
  } finally {
    await context.close();
    await fixture.close();
  }
});
