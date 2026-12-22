import { expect, type Page, test } from "@playwright/test";

const action = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("the built-in JWT crosses the expiry boundary in a local simulation", async ({ page }) => {
  await page.goto("./demo.html#example");
  const main = page.getByRole("main");
  await expect(page.getByText("Sample data only")).toBeVisible();
  await expect(main.getByText("reports:download")).toBeVisible();
  await main.getByText("Time claims", { exact: true }).click();
  await expect(main.getByText("30 min (1800 s)")).toBeVisible();
  await action(page, "Simulate expiry").click();
  await action(page, "exp − 1s").click();
  await expect(main.getByTestId("simulation-outcome")).toHaveText("IN_WINDOW");
  await action(page, "At exp").click();
  await expect(main.getByTestId("simulation-outcome")).toHaveText("EXPIRED");
  await action(page, "History").click();
  await expect(main.getByText("EXPIRED", { exact: true })).toBeVisible();
  await action(page, "Reset demo").click();
  await expect(main.getByText("reports:download")).toBeVisible();
  await page.getByRole("link", { name: "Back to guide" }).click();
  await expect(page).toHaveURL(new URL("./index.html", page.url()).href);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("only Management API moves to the preselected example, and reset restores all samples", async ({
  page,
}) => {
  await page.goto("./demo.html#demo");
  const session = (id: string) => page.getByRole("region", { name: `Session ${id}`, exact: true });
  await expect(session("A")).toContainText("Web API + Management API");
  await session("A").locator("summary").filter({ hasText: "Used by" }).press("Enter");
  await action(page, "Change Management API").click();
  await expect(page.getByRole("main")).toContainText("TEST_C");
  await expect(page.getByRole("main").locator("input,textarea")).toHaveCount(0);
  await expect(action(page, "Replace assignment")).toBeDisabled();
  await action(page, "Only Management API").click();
  await action(page, "Replace assignment").click();
  for (const [id, service] of [
    ["A", "Web API"],
    ["B", "Reports API"],
    ["C", "Management API"],
  ] as const) {
    await expect(session(id).locator(".token-services")).toHaveText(service);
  }
  await action(page, "Storage").click();
  await page
    .getByRole("button", { name: /^qa_session/ })
    .first()
    .click();
  await expect(page.getByText(/Cookie expires 10 min earlier/)).toBeVisible();
  await action(page, "Reset demo").click();
  await expect(session("A")).toContainText("Web API + Management API");
  await expect(session("C")).toHaveCount(0);
});

test("unexpected fragments cannot enable manual entry, extension APIs or network requests", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("./demo.html#unknown");
  const main = page.getByRole("main");
  await expect(main.getByText("Web API + Management API")).toBeVisible();
  requests.length = 0;
  await page.context().setOffline(true);
  for (const fragment of ["#example", "", "#workspace", "#demo"]) {
    await page.evaluate((hash) => {
      location.hash = hash;
    }, fragment);
    await expect(
      main.getByText(fragment === "#example" ? "reports:download" : "Web API + Management API"),
    ).toBeVisible();
    await expect(page.locator('input[type="password"],textarea,[contenteditable]')).toHaveCount(0);
    await expect(action(page, "Refresh APIs")).toHaveCount(0);
    await expect(action(page, "Add token")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await action(page, "Simulator").click();
  await action(page, "HTTP").click();
  await action(page, "Run sequence").click();
  await expect(main.getByTestId("simulation-outcome")).toBeVisible();
  expect(requests).toEqual([]);
});
