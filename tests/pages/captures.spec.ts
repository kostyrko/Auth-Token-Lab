import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { fitGalleryHeading } from "../../scripts/pages-captures";

test("the comparison heading fits a wider font without a third line or clipping", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(`<style>${readFileSync("scripts/pages-captures.css", "utf8")}</style>
    <main><section><h1>What changed<br><span>after renewal?</span></h1></section></main>`);
  const heading = page.locator("h1");
  const fontSize = () => heading.evaluate((h) => Number.parseFloat(getComputedStyle(h).fontSize));
  const original = await fontSize();

  // Force the Linux failure mode even when the host has a narrower system font.
  await page.addStyleTag({ content: "h1 { font-family: monospace; letter-spacing: 0.02em; }" });
  const lineCount = () =>
    heading.evaluate((h) => {
      const range = document.createRange();
      range.selectNodeContents(h);
      return new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size;
    });
  expect(await lineCount()).toBeGreaterThan(2);
  await fitGalleryHeading(heading, "02-compare");
  expect(await lineCount()).toBe(2);
  expect(await fontSize()).toBeLessThan(original);
  expect(await fontSize()).toBeGreaterThanOrEqual(56);
  expect(await heading.evaluate((h) => h.scrollWidth <= h.clientWidth)).toBe(true);
});

test("short headings keep their size and an impossible fit identifies the screenshot", async ({
  page,
}) => {
  await page.setContent(`<style>${readFileSync("scripts/pages-captures.css", "utf8")}</style>
    <main><section><h1>Test expiry<br><span>in seconds</span></h1></section></main>`);
  const heading = page.locator("h1");
  const original = await heading.evaluate((h) => getComputedStyle(h).fontSize);
  await fitGalleryHeading(heading, "05-expiry");
  await expect(heading).toHaveCSS("font-size", original);
  await page.addStyleTag({ content: "main { width: 120px; }" });
  await expect(fitGalleryHeading(heading, "05-expiry")).rejects.toThrow(/05-expiry.*two lines/);
});
