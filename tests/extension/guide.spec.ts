import { expect, type Locator, type Page } from "@playwright/test";
import { checkGuideRows, checkGuideTopics } from "../guide-checks";
import { action, scenarioTest as test } from "../scenario-runner";

async function openLocalTab(from: Page, trigger: Locator, path: string) {
  const wait = from.context().waitForEvent("page");
  await trigger.click();
  const next = await wait;
  await expect(next).toHaveURL(new URL(path, from.url()).href);
  expect(await next.evaluate(() => [window.opener === null, document.referrer])).toEqual([
    true,
    "",
  ]);
  return next;
}

test("the guide warns before leaving the toolbar and never receives a sample", async ({ app }) => {
  await action(app, "Inspect token").click();
  const field = app.getByLabel("Test token", { exact: true });
  await field.fill("DEMO_INPUT_ONLY");
  await action(app, "Guide").press("Enter");
  await expect(app.getByRole("dialog")).toContainText("clear this session");
  await action(app, "Cancel").click();
  await expect(field).toHaveValue("DEMO_INPUT_ONLY");
  await action(app, "Help").click();
  const taskNames = await app.locator("#guide h3").allTextContents();
  await expect(app.locator("#guide")).toContainText("Undo before Finish");
  await action(app, "Open guide").click();
  await expect(app.getByRole("dialog")).toContainText("clear this session");
  const guide = await openLocalTab(app, action(app, "Continue"), "guide.html");
  await expect(guide.locator("h1")).toBeVisible();
  await expect(guide.locator("#start dt a")).toHaveText(taskNames.slice(0, 3));
  expect((await guide.content()).includes("DEMO_INPUT_ONLY")).toBe(false);
  await expect(guide.locator("script, input, form, iframe")).toHaveCount(0);
  expect(
    await guide.evaluate(() =>
      Array.from(document.links).every((link) =>
        link.hash && link.pathname === location.pathname
          ? !!document.getElementById(link.hash.slice(1))
          : ["./popup.html#example", "./popup.html#demo"].includes(link.getAttribute("href") ?? ""),
      ),
    ),
  ).toBe(true);
  for (const width of [320, 768, 1280]) {
    await guide.setViewportSize({ width, height: 680 });
    expect(await guide.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  // The guide opens on install, so its first button leads to the main feature.
  await guide.getByRole("link", { name: "Set it up" }).click();
  await expect(guide.locator("#latest h2")).toBeInViewport();
  await guide.getByRole("navigation").getByText("Run a QA site check").click();
  const checks = guide.locator("#security");
  await expect(checks.locator("h2")).toBeInViewport();
  await expect(checks.locator(".steps strong")).toContainText([
    "Separate window → Open window",
    "Tokens → QA site checks",
    "Start baseline",
    "Check baseline",
    "Start comparison",
    "Check result",
  ]);
  await expect(checks).toContainText("Record server evidence (optional)");
  await guide.getByRole("navigation").getByText("Test your judgment").click();
  const first = guide.locator("#self-check details").first();
  await first.locator("summary").press("Enter");
  await expect(first.getByText("Pending")).toBeVisible();
  await guide.getByRole("navigation").getByText("Common questions").click();
  await guide.locator("#help summary").first().press("Enter");
  await expect(guide.locator("#help details[open] p")).toBeVisible();
});

async function installGuide(app: Page) {
  const url = new URL("guide.html", app.url()).href;
  const guide = app
    .context()
    .pages()
    .find((page) => page.url() === url);
  if (!guide) throw new Error("Missing first-install guide");
  await guide.bringToFront();
  return guide;
}

test("the packaged guide separates three token sources and their cleanup steps", async ({
  app,
}) => {
  const guide = await installGuide(app);
  await expect(guide.locator("#download, #screenshots, #changelog")).toHaveCount(0);
  await checkGuideTopics(guide);
  await checkGuideRows(guide, "#start dl.reference, #status dl");
});

test("both offline tutorials open independent workspaces and reproduce the guide", async ({
  app,
}) => {
  const ctx = app.context();
  let requests = 0;
  ctx.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests++;
  });
  const guide = await installGuide(app);
  await guide.locator("#start").getByRole("link", { name: "Try the tutorials" }).click();
  await expect(guide.locator("#sample h2")).toBeInViewport();
  const example = await openLocalTab(
    guide,
    guide.locator("#sample").getByRole("link", { name: "Try a sample token" }),
    "popup.html#example",
  );
  await expect(example.getByText("reports:download")).toBeVisible();
  await expect(example.getByRole("button", { name: "Show full JWT" })).toHaveCount(0);
  await example.getByText("Issued, usable and expiry times", { exact: true }).click();
  await expect(example.getByText("30 min (1800 s)")).toBeVisible();
  await action(example, "Simulate expiry").click();
  await action(example, "exp − 1s").click();
  await expect(example.getByTestId("simulation-outcome")).toHaveText("IN_WINDOW");
  await action(example, "At exp").click();
  await expect(example.getByTestId("simulation-outcome")).toHaveText("EXPIRED");
  await expect(example.getByTestId("simulation-summary")).toContainText("Expired at 30 minutes.");
  await action(example, "Tokens").click();
  await expect(action(example, "Refresh APIs")).toHaveCount(0);
  await action(example, "Inspect token").click();
  await expect(example.getByLabel("Test token", { exact: true })).toHaveValue("");

  await guide.bringToFront();
  await guide.locator("#sample").getByRole("link", { name: "split a shared token" }).click();
  await expect(guide.locator("#apis h2")).toBeInViewport();
  const demo = await openLocalTab(
    guide,
    guide.locator("#apis").getByRole("link", { name: "Try shared tokens" }),
    "popup.html#demo",
  );
  await expect(demo.getByText("Web API + Management API", { exact: true })).toBeVisible();
  await demo.getByText(/Used by/).click();
  await action(demo, "Change Management API").click();
  await action(demo, "Only Management API").click();
  await action(demo, "Use sample C").click();
  await action(demo, "Replace assignment").click();
  await expect(
    demo.getByText("Management API now uses Session C. Web API and Reports API are unchanged."),
  ).toBeVisible();
  for (const [service, id] of [
    ["Web", "A"],
    ["Management", "C"],
    ["Reports", "B"],
  ] as const) {
    const row = demo.locator(".api-item").filter({ hasText: service });
    await expect(row.locator(".badge")).toHaveText(`Session ${id}`);
  }
  const help = await openLocalTab(demo, action(demo, "Guide"), "guide.html");
  await help.close();
  await expect(action(demo, "Session C")).toBeVisible();
  await expect(action(app, "Demo")).toBeVisible();
  expect(requests).toBe(0);
});
