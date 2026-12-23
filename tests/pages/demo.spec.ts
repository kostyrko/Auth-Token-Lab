import { expect, type Page, test } from "@playwright/test";

const action = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("the built-in JWT crosses the expiry boundary in a local simulation", async ({ page }) => {
  await page.goto("./demo.html#example");
  const main = page.getByRole("main");
  await expect(page.getByText("Sample data only")).toBeVisible();
  await expect(main.getByText("reports:download")).toBeVisible();
  await main.getByText("Issued, usable and expiry times", { exact: true }).click();
  await expect(main.getByText("30 min (1800 s)")).toBeVisible();
  await action(page, "Simulate expiry").click();
  await action(page, "exp − 1s").click();
  await expect(main.getByTestId("simulation-outcome")).toHaveText("IN_WINDOW");
  await action(page, "At exp").click();
  await expect(main.getByTestId("simulation-outcome")).toHaveText("EXPIRED");
  await action(page, "History").click();
  await expect(main.locator(".attempt-summary").first()).toContainText("Expired at 30 minutes.");
  await action(page, "Reset demo").click();
  await expect(main.getByText("reports:download")).toBeVisible();
  await page.getByRole("link", { name: "Back to guide" }).click();
  await expect(page).toHaveURL(new URL("./index.html#sample", page.url()).href);
  await expect(page.locator("#sample h2")).toBeInViewport();
});

test("switching tutorials also changes the return link, including after Back", async ({ page }) => {
  await page.goto("./demo.html#example");
  const back = page.getByRole("link", { name: "Back to guide" });
  await page.getByRole("link", { name: "Shared tokens" }).click();
  await expect(back).toHaveAttribute("href", "./index.html#apis");
  await expect(page.locator("aside h1:visible")).toHaveText("Split a shared token");
  await page.goBack();
  await expect(back).toHaveAttribute("href", "./index.html#sample");
  await expect(page.locator(".choices a[aria-current]")).toHaveText("JWT expiry");
  await expect(page.locator("main")).toContainText("reports:download");
});

test("the Simulator tab keeps the example’s clock and both results across Time and HTTP", async ({
  page,
}) => {
  await page.goto("./demo.html#example");
  await action(page, "Simulator").click();
  const clock = page.getByText("Example token · 30 min", { exact: true });
  const result = page.getByTestId("simulation-summary");
  await expect(clock).toBeVisible();
  await page.getByLabel("Expected outcome").selectOption("EXPIRED");
  await action(page, "At exp").click();
  const expired = "Expired at 30 minutes. This matches your expectation.";
  await expect(result).toContainText(expired);
  await expect(result).toBeInViewport({ ratio: 1 });
  await action(page, "HTTP").click();
  await page.getByLabel("HTTP scenario").selectOption({ label: "Refresh timeout" });
  await action(page, "Run sequence").click();
  const timeout = "Refresh timed out after a 401. No retry. This matches the example.";
  await expect(result).toContainText(timeout);
  await action(page, "Time").click();
  await expect(clock).toBeVisible();
  await expect(page.getByLabel("T+ seconds")).toHaveValue("1800");
  await expect(page.getByLabel("Expected outcome")).toHaveValue("EXPIRED");
  await expect(result).toContainText(expired);
  await action(page, "HTTP").click();
  await expect(result).toContainText(timeout);
  await action(page, "Tokens").click();
  await expect(page.getByRole("main").getByText("reports:download")).toBeVisible();
  await action(page, "Simulate expiry").click();
  await expect(result).toContainText(expired);
  await action(page, "History").click();
  await expect(page.locator(".attempt-summary")).toHaveCount(2);
});

test("only Management API moves to sample C, and reset restores all samples", async ({ page }) => {
  await page.goto("./demo.html#demo");
  const session = (id: string) => page.getByRole("region", { name: `Session ${id}`, exact: true });
  await expect(session("A")).toContainText("Web API + Management API");
  await session("A").locator("summary").filter({ hasText: "Used by" }).press("Enter");
  await action(page, "Change Management API").click();
  await expect(action(page, "Use sample C")).toBeDisabled();
  await expect(page.getByRole("main").locator("input,textarea")).toHaveCount(0);
  await expect(action(page, "Replace assignment")).toBeDisabled();
  await action(page, "Only Management API").click();
  await expect(action(page, "Replace assignment")).toBeDisabled();
  await action(page, "Use sample C").click();
  await action(page, "Replace assignment").click();
  for (const [id, service] of [
    ["A", "Web API"],
    ["B", "Reports API"],
    ["C", "Management API"],
  ] as const) {
    await expect(session(id).locator(".token-services")).toHaveText(service);
  }
  await expect(page.getByRole("heading", { name: "Only Management changed" })).toBeVisible();
  await session("C").getByText("Issued, usable and expiry times").click();
  await expect(session("C").getByText("30 min (1800 s)")).toBeVisible();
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
  await expect(main.getByTestId("simulation-summary")).toBeVisible();
  expect(requests).toEqual([]);
});
