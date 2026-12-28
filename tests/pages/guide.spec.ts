import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import metadata from "../../public/manifest.json" with { type: "json" };
import { checkGuideRows, checkGuideTopics } from "../guide-checks";

test("feature limits and release notes stay beside the correct labels", async ({ page }) => {
  await page.goto("./#status");
  const notes = (version: string) =>
    page.locator("#changelog").getByText(version, { exact: true }).locator("+ dd");
  await expect(notes("0.8.0")).toContainText("Token reading");
  await expect(notes("0.7.1")).toContainText("privacy policy");
  await expect(notes("0.7.0")).toContainText("Latest token per API");
  await expect(notes("0.7.0")).toContainText("offscreen");
  await expect(
    page.locator("#status dt", { hasText: "Renewal limits" }).locator("+ dd"),
  ).toContainText("Get a new token");
  await expect(page.locator("#status dt", { hasText: "Outside" }).locator("+ dd")).toContainText(
    "page memory",
  );
  await expect(
    page.locator("#status dt", { hasText: "On a QA site" }).locator("+ dd"),
  ).toContainText("eight guided checks");
  await checkGuideRows(page, "#start dl.reference, #status dl, #changelog dl");
});

test("the guide links each token source to the right steps and cleanup", async ({ page }) => {
  await page.goto("./");
  await checkGuideTopics(page);
});

test("the current topic follows direct links, subheadings, clicks and browser history", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("./#tab");
  const nav = page.getByRole("navigation");
  const selected = () =>
    nav
      .locator("a")
      .evaluateAll((links) =>
        links
          .filter((link) => Number(getComputedStyle(link).fontWeight) >= 700)
          .map((link) => link.getAttribute("href")),
      );
  await expect.poll(selected).toEqual(["#tab"]);
  await page.locator('#tab a[href="#full-jwt"]').click();
  await expect.poll(selected).toEqual(["#inspect"]);
  await page.goBack();
  await expect.poll(selected).toEqual(["#tab"]);
  await page.locator('#start a[href="#reads"]').click();
  await expect(page.locator("details[open] #reads")).toBeInViewport();
  await expect.poll(selected).toEqual(["#latest"]);
  for (const hash of await nav
    .locator('a[href^="#"]')
    .evaluateAll((links: HTMLAnchorElement[]) => links.map((link) => link.hash))) {
    await nav.locator(`a[href="${hash}"]`).click();
    await expect.poll(selected).toEqual([hash]);
    await expect(page.locator(hash)).toBeInViewport();
  }
  await page.setViewportSize({ width: 375, height: 720 });
  const browse = page.getByRole("link", { name: "Browse all topics" });
  await expect(browse).toBeInViewport();
  await browse.click();
  await nav.getByRole("link", { name: "Feature availability" }).click();
  await expect(nav).toBeHidden();
  await expect(page.locator("#status h2")).toBeInViewport({ ratio: 1 });
});

test("the gallery shows five distinct extension views and opens the corresponding instructions", async ({
  page,
}) => {
  await page.goto("./#screenshots");
  const figures = page.locator("#screenshots figure");
  const images = [
    ["01-latest", "latest"],
    ["02-compare", "changes"],
    ["03-storage", "saved"],
    ["04-site-check", "security"],
    ["05-expiry", "sample"],
  ] as const;
  await expect(figures).toHaveCount(images.length);
  const seen: Buffer[] = [];
  for (const [index, [name, topic]] of images.entries()) {
    const figure = figures.nth(index);
    const image = figure.locator("img");
    const path = `./screens/${name}.png?v=${metadata.version}`;
    await image.scrollIntoViewIfNeeded();
    await expect(image).toHaveAttribute("src", path);
    await expect(image).toHaveAttribute("alt", /\S/);
    await expect(figure.locator("a").first()).toHaveAttribute("href", path);
    await image.evaluate((img: HTMLImageElement) => img.decode());
    expect(
      await image.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]),
    ).toEqual([1280, 800]);
    const png = readFileSync(`_site/screens/${name}.png`);
    expect(
      seen.some((other) => png.equals(other)),
      `Duplicate screenshot: ${name}`,
    ).toBe(false);
    seen.push(png);
    await figure.locator("figcaption a").click();
    await expect(page.locator(`#${topic}:target`)).toBeInViewport();
  }
});

test("the guide, privacy page and demo use the current extension icons", async ({ page }) => {
  const logo = metadata.icons["128"];
  const icon = metadata.icons["32"];
  for (const asset of [logo, icon]) {
    expect(readFileSync(`_site/${asset}`).equals(readFileSync(`dist/${asset}`))).toBe(true);
  }
  for (const path of ["./", "./privacy.html", "./demo.html#example"]) {
    await page.goto(path);
    await expect(page.locator("header img")).toHaveAttribute(
      "src",
      `./${logo}?v=${metadata.version}`,
    );
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
      "href",
      `./${icon}?v=${metadata.version}`,
    );
    expect(
      await page.locator("header img").evaluate((image: HTMLImageElement) => image.naturalWidth),
    ).toBe(128);
  }
});

test("the public guide works under the project prefix without third-party resources", async ({
  page,
  baseURL,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto("./");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("script, input, form, iframe")).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      Array.from(document.links)
        .filter((link) => link.pathname === location.pathname && link.hash)
        .every((link) => document.getElementById(link.hash.slice(1))),
    ),
  ).toBe(true);
  const localLinks = await page
    .locator("a[href]")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(
    localLinks.every(
      (link) =>
        link?.startsWith("#") ||
        link?.startsWith("./") ||
        link === "https://github.com/kostyrko/Auth-Token-Lab",
    ),
  ).toBe(true);
  expect(requests.every((url) => url.startsWith(baseURL ?? "invalid"))).toBe(true);
  await expect(page.locator("#changelog dt").first()).toHaveText(metadata.version);
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
  await page
    .locator("header")
    .getByRole("link", { name: /Download/ })
    .click();
  await expect(page.locator("#download h2")).toBeInViewport();
  await expect(page.locator("#start")).toContainText("In the online demo");
  await expect(page.locator("#start")).not.toContainText("Pin the flask");
  await expect(page.locator("#download .kicker")).toHaveText(
    `Recommended QA preview · v${metadata.version}`,
  );
  await expect(page.locator("#download .steps li").last()).toContainText("Pin the flask");
  await expect(page.locator("#download a[download]:visible")).toHaveCount(1);
  await expect(page.getByRole("link", { name: /Download for Chrome/ })).toHaveAttribute(
    "href",
    `./downloads/auth-token-lab-${metadata.version}.zip`,
  );
  await page.getByRole("link", { name: "Common questions" }).click();
  await page.locator("#help summary").first().press("Enter");
  await expect(page.locator("#help details[open] p")).toBeVisible();
});

test("the public privacy policy is reachable from the download and works without scripts", async ({
  page,
  baseURL,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("./");
  for (const section of ["nav", "footer", "#download"]) {
    await expect(
      page.locator(section).getByRole("link", { name: "Privacy policy" }),
    ).toHaveAttribute("href", "./privacy.html");
  }
  await page.locator("#download").getByRole("link", { name: "Privacy policy" }).click();
  await expect(page).toHaveURL(new URL("privacy.html", baseURL).href);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
  await expect(page.locator("script, input, form, iframe")).toHaveCount(0);
  await expect(page.locator("#access")).toContainText("HttpOnly");
  await expect(page.locator("#retention")).toContainText("Turning off Token reading");
  await expect(page.locator("#sharing")).toContainText("clipboard history");
  await expect(page.locator("#limited-use a")).toHaveAttribute(
    "href",
    "https://developer.chrome.com/docs/webstore/program-policies/limited-use",
  );
  expect(
    await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')).every((link) =>
        document.getElementById(link.hash.slice(1)),
      ),
    ),
  ).toBe(true);
  for (const width of [1280, 768, 320]) {
    await page.setViewportSize({ width, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await page
    .locator("footer")
    .getByRole("link", { name: /Back to guide/ })
    .click();
  await expect(page).toHaveURL(new URL("index.html", baseURL).href);
  expect(requests.every((url) => url.startsWith(baseURL ?? "invalid"))).toBe(true);
});

test("the guide separates QA site checks, server evidence and the real storage change", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 720 });
  await page.goto("./");
  await expect(page.getByRole("link", { name: "Set it up" })).toBeInViewport();
  const checkLink = page.getByRole("link", { name: "Check a QA site" });
  await expect(checkLink).toBeInViewport();
  await checkLink.click();
  const panel = page.locator("#security");
  await expect(panel.locator("h2")).toBeInViewport();
  await expect(panel.locator(".steps")).toContainText("Tokens → QA site checks");
  await expect(panel.locator(".checks summary strong")).toHaveText([
    "Session expiry",
    "Shared sessions",
    "Access denied",
    "Inconsistent authorization",
    "Session recovery",
    "Cookie lifetime",
    "Invalid session state",
    "Missing storage entry",
  ]);
  const invalid = panel.locator("details").filter({ hasText: "Invalid session state" });
  await invalid.locator("summary").press("Enter");
  await expect(invalid.getByText(/still present but no longer valid/)).toBeVisible();
  const missing = panel.locator("details").filter({ hasText: "Missing storage entry" });
  await missing.locator("summary").click();
  await missing.getByRole("link", { name: "missing-entry test" }).click();
  await expect(page.locator("#storage h2")).toBeInViewport();
  await expect(page.locator("#storage aside")).toContainText("cannot undo the deletion");
  await page.getByRole("link", { name: "Browse all topics" }).click();
  await page.getByRole("navigation").getByRole("link", { name: "Test your judgment" }).click();
  const quiz = page.locator("#self-check");
  await expect(quiz.locator("h3")).toBeInViewport();
  const answers = [
    "No evidence or unclear",
    "Data withheld before recovery",
    "Data released before recovery",
    "Evidence only after recovery",
  ];
  for (const [index, answer] of answers.entries()) {
    const run = quiz.locator("details").nth(index);
    await expect(run.locator("p")).toBeHidden();
    await run.locator("summary").press("Enter");
    await expect(run.locator("p")).toBeVisible();
    await expect(run.locator("p")).toContainText(answer);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("the guide distinguishes tester-supplied tokens from built-in samples", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto("./");
  await page.locator("#start").getByRole("link", { name: "Test this tab" }).click();
  const section = page.locator("#tab");
  await expect(section.locator("h2")).toBeInViewport();
  await expect(section.locator(".steps")).toContainText("Tokens → Test this tab");
  await expect(section.locator(".steps")).toContainText("Don’t copy");
  await expect(section.locator("aside")).toContainText("last token you saved");
  const copy = section.locator("details").filter({ hasText: "After saving" });
  await copy.locator("summary").press("Enter");
  await expect(copy.getByText(/after a successful save/)).toBeVisible();
  await expect(copy.getByText("Turn off copying on save")).toBeVisible();
  const recent = section.locator("details").filter({ hasText: "Recent test tokens" });
  await recent.locator("summary").click();
  await expect(recent.getByText("Keep my last 10 test tokens")).toBeVisible();
  await expect(recent.getByText(/empty the list and turn the option off/)).toBeVisible();
  await section.getByRole("link", { name: "read more fields" }).click();
  await expect(page.locator("#full-jwt")).toBeInViewport();
  await expect(page.locator("#inspect").getByText(/personal data/)).toBeInViewport();
  await expect(page.locator("#inspect").getByText("Show full JWT")).toBeVisible();
  await expect(page.locator("#inspect").getByText(/30 seconds/)).toContainText("Hide full JWT");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("both tutorial links lead to the sample-only browser demo", async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto("./");
  await page.getByRole("link", { name: "Try without installing" }).click();
  await expect(page.locator("#sample h2")).toBeInViewport();
  for (const [topic, label, hash, content] of [
    ["sample", "Try a sample token", "example", "reports:download"],
    ["apis", "Try shared tokens", "demo", "Web API + Management API"],
  ] as const) {
    const section = page.locator(`#${topic}`);
    const opened = context.waitForEvent("page");
    await section.getByRole("link", { name: label }).click();
    const tab = await opened;
    await expect(tab).toHaveURL(new URL(`demo.html#${hash}`, baseURL).href);
    await expect(tab.locator("main")).toContainText(content);
    await expect(tab.locator("aside h1:visible")).toHaveText(
      await section.locator("h2").innerText(),
    );
    await expect(tab.locator("aside li:visible")).toHaveText(
      await section.locator(".steps li").allTextContents(),
    );
    await expect(tab.locator(".choices a[aria-current]")).toHaveAttribute("href", `#${hash}`);
    await expect(tab.locator('input[type="password"],textarea')).toHaveCount(0);
    await expect(tab.getByRole("button", { name: "Show full JWT" })).toHaveCount(0);
    expect(await tab.evaluate(() => [window.opener === null, document.referrer])).toEqual([
      true,
      "",
    ]);
    await tab.getByRole("link", { name: "Back to guide" }).click();
    await expect(tab).toHaveURL(new URL(`index.html#${topic}`, baseURL).href);
    await expect(tab.locator(`#${topic} h2`)).toBeInViewport();
    await tab.close();
  }
});

test("the download contains the verified extension at the ZIP root", async ({ page }) => {
  await page.goto("./#download");
  const filename = `auth-token-lab-${metadata.version}.zip`;
  const downloading = page.waitForEvent("download");
  await page.locator(`a[download][href="./downloads/${filename}"]`).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(filename);
  const path = await download.path();
  const entries = execFileSync("unzip", ["-Z1", path], { encoding: "utf8" }).trim().split("\n");
  expect(entries).toContain("manifest.json");
  expect(entries).toContain("capture.js");
  expect(entries).toHaveLength(15);
  for (const entry of entries) {
    expect(entry).toMatch(
      /^(?:[\w-]+\.(?:html|css|js|json)|(?:assets|icons)\/[\w-]+\.(?:css|js|png))$/,
    );
    const built = readFileSync(`dist/${entry}`);
    expect(execFileSync("unzip", ["-p", path, entry]).equals(built), entry).toBe(true);
  }
});
