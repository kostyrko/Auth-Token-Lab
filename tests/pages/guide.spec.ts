import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import metadata from "../../public/manifest.json" with { type: "json" };

test("the public guide works under the project prefix without third-party resources", async ({
  page,
  baseURL,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto("./");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("script, input, form, iframe")).toHaveCount(0);
  await expect(page.locator("#screenshots img")).toHaveCount(3);
  expect(
    await page.evaluate(() =>
      Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0),
    ),
  ).toBe(true);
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
    /-mvp.zip$/,
  );
  await page.getByRole("link", { name: "Common questions" }).click();
  await page.locator("#help summary").first().press("Enter");
  await expect(page.locator("#help details[open] p")).toBeVisible();
});

test("both tutorial links lead to the sample-only browser demo", async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto("./");
  for (const [label, hash, content] of [
    ["Try without installing", "example", "reports:download"],
    ["Try shared tokens", "demo", "Web API + Management API"],
  ] as const) {
    const opened = context.waitForEvent("page");
    await page.getByRole("link", { name: label }).click();
    const tab = await opened;
    await expect(tab).toHaveURL(new URL(`demo.html#${hash}`, baseURL).href);
    await expect(tab.locator("main")).toContainText(content);
    await expect(tab.locator('input[type="password"],textarea')).toHaveCount(0);
    expect(await tab.evaluate(() => [window.opener === null, document.referrer])).toEqual([
      true,
      "",
    ]);
    await tab.getByRole("link", { name: "Back to guide" }).click();
    await expect(tab).toHaveURL(new URL("index.html", baseURL).href);
    await tab.close();
  }
});

for (const [variant, folder] of [
  ["mvp", "dist"],
  ["labs", "dist-labs"],
] as const) {
  test(`${variant} download contains the verified extension at the ZIP root`, async ({ page }) => {
    await page.goto("./#download");
    const filename = `auth-token-lab-${metadata.version}-${variant}.zip`;
    if (variant === "labs")
      await page.locator("#download summary").filter({ hasText: "Experimental tools" }).click();
    const downloading = page.waitForEvent("download");
    await page.locator(`a[download][href="./downloads/${filename}"]`).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(filename);
    const path = await download.path();
    const entries = execFileSync("unzip", ["-Z1", path], { encoding: "utf8" }).trim().split("\n");
    expect(entries).toContain("manifest.json");
    expect(entries).toHaveLength(11);
    for (const entry of entries) {
      expect(entry).toMatch(
        /^(?:[\w-]+\.(?:html|css|js|json)|(?:assets|icons)\/[\w-]+\.(?:css|js|png))$/,
      );
      const built = readFileSync(`${folder}/${entry}`);
      expect(execFileSync("unzip", ["-p", path, entry]).equals(built), entry).toBe(true);
    }
  });
}
