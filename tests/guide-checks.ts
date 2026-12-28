import { expect, type Page } from "@playwright/test";

export async function checkGuideTopics(page: Page) {
  const tasks = [
    ["latest", "Latest token per API", "Enable on this tab", "Token reading"],
    ["tab", "Test this tab", "Save token", "Stop testing"],
    ["saved", "Tokens saved by this site", "Find tokens", "Finish"],
  ] as const;
  const chooser = page.locator("#start dt a");
  await expect(chooser).toHaveText(tasks.map(([, title]) => title));
  for (const [id, title, start, finish] of tasks) {
    await page.locator("#start").getByRole("link", { name: title, exact: true }).click();
    const section = page.locator(`#${id}`);
    await expect(section.locator("h2")).toBeInViewport();
    await expect(section.locator("h2")).toHaveText(title);
    await expect(section.locator(".steps")).toContainText(start);
    await expect(section.locator(".steps")).toContainText(finish);
    for (const [other] of tasks) {
      if (other !== id) await expect(section.locator(`a[href="#${other}"]`).first()).toBeVisible();
    }
  }
  await expect(page.locator("#tab")).toContainText("never changes the site or its requests");
  await expect(page.locator("#saved .steps")).toContainText("Undo");
  await expect(page.locator("#storage aside")).toContainText("cannot undo the deletion");
}

// Assert the rendered rows, since valid definition lists with extra descriptions
// previously put release text in the version column on wide screens.
export async function checkGuideRows(page: Page, selector: string) {
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const lists = await page.locator(selector).evaluateAll((lists) =>
      lists.map((list) =>
        Array.from(list.children, (node) => {
          const { left, right, top, bottom } = node.getBoundingClientRect();
          return { tag: node.tagName, left, right, top, bottom };
        }),
      ),
    );
    expect(lists.length).toBeGreaterThan(0);
    for (const rows of lists) {
      expect(rows.length).toBeGreaterThan(0);
      for (let i = 0; i < rows.length; i += 2) {
        const label = rows[i];
        const description = rows[i + 1];
        if (!label || !description) throw new Error(`Incomplete guide row at ${width}px`);
        expect([label.tag, description.tag], `row ${i / 2 + 1} at ${width}px`).toEqual([
          "DT",
          "DD",
        ]);
        if (width > 660) {
          expect(label.top).toBeCloseTo(description.top);
          expect(label.right).toBeLessThanOrEqual(description.left);
        } else {
          expect(label.left).toBeCloseTo(description.left);
          expect(label.bottom).toBeLessThanOrEqual(description.top);
        }
        const next = rows[i + 2];
        if (next) expect(description.bottom).toBeLessThanOrEqual(next.top);
      }
    }
  }
}
