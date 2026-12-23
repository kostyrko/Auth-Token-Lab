import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, type Locator, type Page } from "@playwright/test";
import manifest from "../public/manifest.json" with { type: "json" };
import {
  callApi,
  openLinkedWindow,
  openToolbar,
  popupClick,
  popupTexts,
  sampleJwt,
  startSite,
} from "../tests/extension/qa-tab.ts";
import { action, guideOpened } from "../tests/scenario-runner.ts";

// The system font varies by runner. Preserve the two lines separated by <br>
// and keep the original size whenever both fit beside the extension.
export async function fitGalleryHeading(heading: Locator, name: string) {
  const minimum = 56;
  const fits = await heading.evaluate(async (element: HTMLElement, minSize) => {
    await document.fonts.ready;
    const style = getComputedStyle(element);
    for (let size = Number.parseFloat(style.fontSize); size >= minSize; size--) {
      element.style.fontSize = `${size}px`;
      const height = element.getBoundingClientRect().height;
      const twoLines = 2 * Number.parseFloat(style.lineHeight);
      if (Math.abs(height - twoLines) < 1 && element.scrollWidth <= element.clientWidth)
        return true;
    }
    return false;
  }, minimum);
  assert(fits, `${name}: heading cannot fit on two lines at ${minimum}px or larger`);
}

export async function captureScreens(output: string) {
  const path = realpathSync("dist");
  const origin = "http://qa.example.test";
  const fixture = await startSite();
  try {
    // The reserved example host resolves only to the loopback fixture in this fresh profile.
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      colorScheme: "dark",
      timezoneId: "UTC",
      locale: "en-US",
      args: [
        `--disable-extensions-except=${path}`,
        `--load-extension=${path}`,
        "--no-proxy-server",
        `--host-resolver-rules=MAP qa.example.test ${new URL(fixture.origin).host}, MAP * ~NOTFOUND`,
      ],
    });
    try {
      await context.route(/^https?:/, (route) =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
      );
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
      const app = await context.newPage();
      await app.goto(new URL("popup.html", worker.url()).href);
      await guideOpened(context);
      const site = await context.newPage();
      await site.goto(origin);
      await expect(site.locator("h1")).toHaveText("QA app");
      await openToolbar(app, site);
      await popupClick(app, "Enable on this tab");
      await expect.poll(() => popupTexts(app, ".latest-tokens .badge")).toEqual(["On"]);

      const now = Math.floor(Date.now() / 1000);
      const reports = sampleJwt({
        aud: "reports",
        roles: ["viewer"],
        scope: "reports:read",
        iat: now - 600,
        exp: now + 1200,
      });
      const renewed = sampleJwt({
        aud: "reports",
        roles: ["viewer", "editor"],
        scope: "reports:read reports:download",
        iat: now,
        exp: now + 4800,
      });
      const web = sampleJwt({ aud: "web", scope: "profile:read", iat: now - 300, exp: now + 1800 });
      for (const [service, token] of [
        ["reports", reports],
        ["web", web],
        ["web", web],
        ["management", web],
        ["reports", renewed],
      ] as const) {
        await callApi(site, `${origin}/api/${service}/list`, `Bearer ${token}`);
      }
      await expect.poll(() => popupTexts(app, ".latest-api .token-selector")).toHaveLength(3);
      const view = await openLinkedWindow(app);
      await view.setViewportSize({ width: 580, height: 716 });
      await expect(view.locator("#target")).toContainText("qa.example.test");
      await expect(view.locator(".latest-tokens")).toContainText("token changed 1 time");
      const stage = await context.newPage();
      await stage.setViewportSize({ width: 1280, height: 800 });
      const logo = readFileSync(join(path, manifest.icons["128"])).toString("base64");

      async function capture(
        page: Page,
        start: Locator,
        name: string,
        title: string,
        accent: string,
        caption: string,
        gap = 10,
      ) {
        await page.mouse.move(0, 0);
        await start.evaluate((node, gap) => {
          node.scrollIntoView({ block: "start" });
          node.closest("main")?.scrollBy(0, -gap);
        }, gap);
        await expect(start).toBeInViewport();
        await expect(page.locator("#version")).toContainText(manifest.version);
        const text = await page.locator("body").innerText();
        assert(
          ![reports, renewed, web].some((token) => text.includes(token)) &&
            !/eyJ[\w-]+\.|@|https?:\/\/|127\.0\.0\.1|localhost|\/Users\//i.test(text),
          "Unexpected data in screenshot",
        );
        const screen = await page.screenshot({ animations: "disabled" });
        await stage.setContent(`<!doctype html><meta charset="utf-8"><style>${readFileSync("scripts/pages-captures.css", "utf8")}</style>
        <main>
          <header><img src="data:image/png;base64,${logo}" width="48" height="48">Auth Token Lab</header>
          <section><h1>${title}<br><span>${accent}</span></h1><p>${caption}</p></section>
          <footer>Sample data</footer>
        </main>
        <img class="screen" src="data:image/png;base64,${screen.toString("base64")}">`);
        await fitGalleryHeading(stage.locator("h1"), name);
        const image = await stage.screenshot({ path: join(output, `${name}.png`) });
        assert.equal(image.readUInt32BE(16), 1280);
        assert.equal(image.readUInt32BE(20), 800);
        console.log(`Captured ${name} (1280 × 800)`);
      }

      await capture(
        view,
        view.locator(".latest-tokens"),
        "01-latest",
        "Latest token",
        "per API",
        "See which Bearer token your QA tab sent and how long it has left.",
      );
      await action(view, "Reports API").click();
      await action(view, "What changed since the last token?").click();
      const diff = view.getByRole("region", { name: "What changed", exact: true });
      await expect(diff).toContainText("+ editor");
      await capture(
        view,
        action(view, "What changed since the last token?"),
        "02-compare",
        "What changed",
        "after renewal?",
        "Compare roles, permissions and expiry across two versions of a JWT.",
        4,
      );

      await site.evaluate(
        ([reports, web]) => {
          localStorage.setItem("web_token", web);
          sessionStorage.setItem("reports_token", reports);
        },
        [renewed, web] as const,
      );
      await view.setViewportSize({ width: 580, height: 650 });
      await action(view, "Storage").click();
      await action(view, "Find tokens").click();
      await expect(view.locator(".site-tokens")).toContainText("Sent to Reports API");
      await capture(
        view,
        view.locator(".site-tokens"),
        "03-storage",
        "Find saved",
        "tokens",
        "Match stored tokens to the APIs that used them. Review edits before you confirm.",
      );
      await action(view, "Finish").click();
      await view.setViewportSize({ width: 580, height: 662 });
      await action(view, "Tokens").click();
      await action(view, "QA site checks").click();
      await view
        .getByRole("combobox", { name: "Check", exact: true })
        .selectOption({ label: "Access denied" });
      await view
        .getByRole("combobox", { name: "API", exact: true })
        .selectOption({ label: "Reports API" });
      for (const [start, finish, code] of [
        ["Start baseline", "Check baseline", 200],
        ["Start comparison", "Check result", 403],
      ] as const) {
        // Show distinct observation times without mocking the page's resource timing clock.
        if (code === 403) {
          const second = Math.floor(Date.now() / 1000);
          await view.waitForFunction(
            (previous) => Math.floor(Date.now() / 1000) > previous,
            second,
          );
        }
        await action(view, start).click();
        await expect(action(view, finish)).toBeVisible();
        const url = `${origin}/api/reports/${code}`;
        await site.route(url, (route) => route.fulfill({ status: code, body: "test" }));
        await callApi(site, url);
        await site.waitForFunction((url) => performance.getEntriesByName(url).length > 0, url);
        await action(view, finish).click();
        await expect(view.locator(".check-round").last()).toContainText(`HTTP ${code}`);
      }
      await capture(
        view,
        view.getByRole("heading", { name: "Access denied", exact: true }),
        "04-site-check",
        "Check access",
        "after a change",
        "Compare HTTP status codes for the same action. Verify server behavior separately.",
        2,
      );

      const example = await context.newPage();
      await example.setViewportSize({ width: 580, height: 700 });
      await example.clock.setFixedTime(new Date("2030-01-01T10:00:00Z"));
      await example.goto(new URL("popup.html#example", worker.url()).href);
      await action(example, "Simulate expiry").click();
      await example.getByLabel("Expected outcome").selectOption("EXPIRED");
      await action(example, "At exp").click();
      await expect(example.getByTestId("simulation-outcome")).toHaveText("EXPIRED");
      await capture(
        example,
        example.getByText("Example token · 30 min", { exact: true }),
        "05-expiry",
        "Test expiry",
        "in seconds",
        "Jump to the moment a sample JWT expires without changing your system clock.",
        2,
      );
    } finally {
      await context.close();
    }
  } finally {
    await fixture.close();
  }
}
