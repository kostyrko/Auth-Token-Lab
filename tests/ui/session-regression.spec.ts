import { expect, type Page } from "@playwright/test";
import { action, scenarioTest as test } from "../scenario-runner";

const card = (app: Page, id: string) =>
  app.getByRole("region", { name: `Session ${id}`, exact: true });
const field = (app: Page) => app.getByLabel("Test token", { exact: true });

async function aliases(app: Page, ...names: string[]) {
  for (const name of names) {
    await action(app, "Add service alias").click();
    await app.getByLabel("Service alias", { exact: true }).fill(name);
    await action(app, "Save alias").click();
  }
}

async function start(app: Page, ...services: string[]) {
  await action(app, "Add token").click();
  for (const name of services) await app.getByRole("checkbox", { name, exact: true }).check();
}

async function assign(app: Page, sample: string, ...services: string[]) {
  await start(app, ...services);
  await field(app).fill(sample);
  await action(app, "Assign").click();
}

for (const count of [1, 16]) {
  test(`assignment starts at the first of ${count} APIs and focuses the result without a second paste`, async ({
    app,
  }) => {
    const name = `API ${count}`;
    await aliases(app, ...Array.from({ length: count }, (_, i) => `API ${i + 1}`));
    await start(app);
    const group = app.getByRole("group", { name: "Which APIs should use this token?" });
    await expect(group).toBeFocused();
    await expect(app.getByRole("checkbox", { name: "API 1", exact: true })).toBeInViewport({
      ratio: 1,
    });
    await field(app).fill("TEST_SYNTHETIC");
    await action(app, "Assign").click();
    await expect(group).toBeFocused();
    await expect(app.getByRole("alert")).toBeInViewport({ ratio: 1 });
    await app.getByRole("checkbox", { name, exact: true }).check();
    await expect(app.getByRole("alert")).toHaveCount(0);
    await action(app, "Assign").click();
    await expect(action(app, "Session A")).toBeFocused();
    await expect(action(app, "Session A")).toBeInViewport({ ratio: 1 });
    await expect(card(app, "A").getByText(name, { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(app.getByRole("status")).toHaveText(`${name} now uses Session A.`);
  });
}

test("the Demo editor keeps the shared scope and selected sample visible during corrections", async ({
  app,
}) => {
  await action(app, "Demo").click();
  await action(app, "Continue").click();
  await card(app, "A")
    .getByText(/Used by/)
    .click();
  await action(app, "Change Management API").click();
  await expect(action(app, "Only Management API")).toBeInViewport({ ratio: 1 });
  await expect(action(app, "All services using A")).toBeInViewport({ ratio: 1 });
  await action(app, "Cancel").click();
  await start(app);
  await action(app, "Use sample C").click();
  await action(app, "Assign").click();
  await expect(app.getByRole("alert")).toBeInViewport({ ratio: 1 });
  await app.getByRole("checkbox", { name: /Management/ }).check();
  await expect(app.getByRole("alert")).toHaveCount(0);
  await action(app, "Replace assignment").click();
  await expect(card(app, "C")).toContainText("Demo · Synthetic times");
});

// Compare only synthetic samples inside the test page. Expose a count and a boolean.
async function mockClipboard(app: Page, expected: string[]) {
  await app.evaluate((values) => {
    const state = document.documentElement.dataset;
    state.writes = "0";
    state.matches = "yes";
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value: string) => {
          const index = Number(state.writes);
          if (values[index] !== value) state.matches = "no";
          state.writes = String(index + 1);
        },
      },
    });
  }, expected);
  return async (count: number) => {
    await expect(app.locator("html")).toHaveAttribute("data-writes", String(count));
    await expect(app.locator("html")).toHaveAttribute("data-matches", "yes");
  };
}

test("QA-19 · normalize one prefix, reject ambiguous inputs and preserve exactly 16 KiB", async ({
  app,
}) => {
  const limit = "x".repeat(16 * 1024);
  const copies = await mockClipboard(app, ["TEST_A", limit]);
  await aliases(app, "Web", "Reports");
  await start(app, "Web");
  const input = field(app);
  for (const [sample, error] of [
    ["  ", "Paste a test token first."],
    ["Bearer bearer TEST_A", "Keep at most one Bearer prefix."],
    [`${limit}x`, "The sample exceeds the 16 KiB limit."],
  ] as const) {
    await input.fill(sample);
    await action(app, "Assign").click();
    await expect(app.getByText(error, { exact: true })).toBeVisible();
    expect((await input.inputValue()).length).toBe(0);
  }
  await input.evaluate((node) => {
    const data = new DataTransfer();
    data.setData("text/plain", "TEST_A\r\nTEST_B");
    node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true }));
  });
  await expect(
    app.getByText("Use one line without spaces inside the token.", { exact: true }),
  ).toBeVisible();
  await input.fill("TEST_CANCEL");
  await action(app, "Cancel").click();
  await start(app, "Web");
  expect((await input.inputValue()).length).toBe(0);
  await input.fill("   bearer   TEST_A   ");
  await action(app, "Assign").click();
  await copies(0);
  await action(app, "Copy token").click();
  await copies(1);
  await assign(app, limit, "Reports");
  await action(app, "Copy token").click();
  await copies(2);
  expect(await app.evaluate(() => /TEST_CANCEL|TEST_A|x{128}/.test(document.body.outerHTML))).toBe(
    false,
  );
});

test("QA-20 · separate unknown expiry from malformed data and ignore HTML in claims", async ({
  app,
}) => {
  const requests: string[] = [];
  app.on("request", (request) => requests.push(request.resourceType()));
  await aliases(app, "Web", "Reports", "Management", "Archive");
  await assign(app, "TEST_A", "Web");
  await assign(app, "a.!.c", "Reports");
  await assign(app, "a.b.c.d.e", "Management");
  await expect(card(app, "A")).toContainText("Opaque · Expiry unknown");
  await expect(card(app, "B")).toContainText("Malformed token");
  await expect(card(app, "C")).toContainText("Unsupported JWE");

  const synthetic = (sub: string) =>
    `a.${Buffer.from(JSON.stringify({ iat: 0, sub })).toString("base64url")}.c`;
  await start(app, "Archive");
  await field(app).fill(synthetic("x".repeat(12 * 1024 + 1)));
  await action(app, "Assign").click();
  await expect(
    app.getByText("The sample exceeds the 16 KiB limit.", { exact: true }),
  ).toBeVisible();
  await field(app).fill(synthetic("<strong>FOREIGN_MARKER</strong>"));
  await action(app, "Assign").click();
  const last = card(app, "D");
  await expect(last).toContainText("JWT · Unverified");
  await expect(last).toContainText("Expiry unknown");
  await last.getByText("Issued, usable and expiry times").click();
  await expect(last).toContainText("Not declared");
  expect(await app.evaluate(() => document.body.outerHTML.includes("FOREIGN_MARKER"))).toBe(false);
  expect(requests).toEqual([]);
});

async function shared(app: Page) {
  await aliases(app, "Web", "Management", "Reports");
  await assign(app, "TEST_A", "Web", "Management");
  await assign(app, "TEST_B", "Reports");
  await action(app, "Session A").click();
  await card(app, "A")
    .getByText(/Used by/)
    .click();
}

for (const all of [false, true]) {
  test(`QA-22 · replace ${all ? "both selected services" : "Management only"} and copy the new sample`, async ({
    app,
  }) => {
    const copies = await mockClipboard(app, ["TEST_C", "TEST_B", ...(all ? [] : ["TEST_A"])]);
    await shared(app);
    await action(app, "Change Management").click();
    if (all) await action(app, "All services using A").click();
    await expect(app.getByRole("checkbox", { name: /Web/ })).toBeChecked({ checked: all });
    await expect(app.getByRole("checkbox", { name: /Management/ })).toBeChecked();
    await expect(app.getByRole("checkbox", { name: /Reports/ })).not.toBeChecked();
    await field(app).fill("TEST_C");
    await action(app, "Replace assignment").click();
    await expect(
      card(app, "C").getByText(all ? "Web + Management" : "Management", { exact: true }),
    ).toBeVisible();
    await action(app, "Copy token").click();
    await copies(1);
    await action(app, "Session B").click();
    await expect(card(app, "B").getByText("Reports", { exact: true })).toBeVisible();
    await action(app, "Copy token").click();
    await copies(2);
    if (all) await expect(card(app, "A")).toHaveCount(0);
    else {
      await action(app, "Session A").click();
      await expect(card(app, "A").getByText("Web", { exact: true })).toBeVisible();
      await action(app, "Copy token").click();
      await copies(3);
    }
  });
}

test("QA-23 · final detachment invalidates the old card and relabeling preserves B", async ({
  app,
}) => {
  const copies = await mockClipboard(app, ["TEST_A", "TEST_B"]);
  await shared(app);
  await action(app, "Detach Web").click();
  await expect(card(app, "A").getByText("Management", { exact: true })).toBeVisible();
  await action(app, "Copy token").click();
  await copies(1);
  const stale = await action(app, "Copy token").elementHandle();
  await card(app, "A").getByText("Used by", { exact: true }).click();
  await action(app, "Detach Management").click();
  await expect(card(app, "A")).toHaveCount(0);
  await app
    .locator(".api-item")
    .filter({ hasText: "Reports" })
    .getByRole("button", { name: "Rename" })
    .click();
  await app.getByLabel("Service alias", { exact: true }).fill("Renamed reports");
  await action(app, "Save alias").click();
  await expect(card(app, "B").getByText("Renamed reports", { exact: true })).toBeVisible();
  await stale?.evaluate((node) => (node as HTMLButtonElement).click());
  await copies(1);
  await action(app, "Copy token").click();
  await copies(2);
  await start(app, "Web");
  const picker = app.getByRole("combobox", { name: /Use existing session/ });
  await expect(picker.locator("option")).toHaveText(["New test token", "Session B"]);
  await action(app, "Cancel").click();
  await action(app, "History").click();
  await expect(app.getByText("Detach service", { exact: true })).toHaveCount(2);
  expect(
    await app.evaluate(() =>
      /TEST_A|TEST_B|Renamed reports|Management/.test(
        document.querySelector("main")?.outerHTML ?? "",
      ),
    ),
  ).toBe(false);
});

test("QA-24 · remask on selection and timeout, then discard active session on Clear and reload", async ({
  app,
}) => {
  await app.clock.install();
  await shared(app);
  const visible = () => app.evaluate(() => document.body.textContent?.includes("TEST_A"));
  await action(app, "Reveal").click();
  expect(await visible()).toBe(true);
  await action(app, "Session B").click();
  expect(await visible()).toBe(false);
  await action(app, "Session A").click();
  await action(app, "Reveal").click();
  expect(await visible()).toBe(true);
  await app.clock.fastForward(10_000);
  expect(await visible()).toBe(false);
  await expect(action(app, "Reveal")).toBeVisible();
  await action(app, "Simulator").click();
  await action(app, "At exp").click();
  await action(app, "Export").click();
  await action(app, "Preview JSON").click();
  await expect(app.getByTestId("export-preview")).toBeVisible();
  await action(app, "Tokens").click();
  await action(app, "Session A").click();
  await action(app, "Reveal").click();
  const revealed = await card(app, "A").locator("code").elementHandle();
  expect(await visible()).toBe(true);
  await action(app, "Clear session").click();
  await action(app, "Continue").click();
  expect(
    await revealed?.evaluate((node) => !node.isConnected && !node.textContent?.includes("TEST_A")),
  ).toBe(true);
  async function empty() {
    expect(await visible()).toBe(false);
    await expect(action(app, "Add token")).toBeDisabled();
    await expect(app.getByRole("button", { name: /^Session [AB]$/ })).toHaveCount(0);
    await action(app, "History").click();
    for (const source of ["Manual", "Simulation", "Export"]) {
      await app.getByLabel("Filter by source").selectOption(source);
      await expect(app.getByRole("listitem")).toHaveCount(0);
    }
    await action(app, "Export").click();
    await expect(app.getByTestId("export-preview")).toHaveCount(0);
    await expect(action(app, "Open simulator")).toBeVisible();
  }
  await app.clock.fastForward(10_000);
  await empty();
  await app.reload();
  await empty();
});
