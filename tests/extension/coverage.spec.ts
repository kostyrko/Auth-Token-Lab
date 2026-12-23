import { expect, type Page } from "@playwright/test";
import { action, scenarioTest as test } from "../scenario-runner";

async function alias(page: Page, name: string) {
  await action(page, "Add service alias").click();
  await page.getByLabel("Service alias", { exact: true }).fill(name);
  await action(page, "Save alias").click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
}

async function assign(page: Page, services: string[], claims: Record<string, string | number>) {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  await action(page, "Add token").click();
  for (const name of services) {
    const box = page.getByRole("checkbox", { name, exact: true });
    await expect(box).not.toBeChecked();
    await box.check();
  }
  await page.getByLabel("Test token", { exact: true }).fill(`e30.${payload}.TEST`);
  await action(page, "Assign").click();
  await expect(
    page.getByRole("heading", { name: "Which APIs should use this token?" }),
  ).toHaveCount(0);
}

async function demo(page: Page) {
  await action(page, "Demo").click();
  await action(page, "Continue").click();
  await expect(action(page, "Exit Demo")).toBeVisible();
}

const session = (page: Page, id: string) =>
  page.getByRole("region", { name: `Session ${id}`, exact: true });

test("QA-10 · missing time claims in the packaged session cards", async ({ app }) => {
  await app.clock.setFixedTime(new Date(59_000));
  const cases = [
    ["A", { iat: 0, nbf: 5 }, "No expiry time", "Expiry unknown", "Unknown"],
    ["B", { nbf: 5, exp: 60 }, "Within the token’s time window", "1s left", "Unknown"],
    ["C", { iat: 0, exp: 60 }, "Within the token’s time window", "1s left", "1 min (60 s)"],
    ["D", { exp: 60 }, "Within the token’s time window", "1s left", "Unknown"],
    ["E", { nbf: 60 }, "Not valid yet", "Expiry unknown", "Unknown"],
  ] as const;
  for (const [id, claims, status, countdown, ttl] of cases) {
    const service = `Service ${id}`;
    await alias(app, service);
    await assign(app, [service], claims);
    const card = session(app, id);
    await expect(card).toContainText(status);
    await expect(card).toContainText(countdown);
    await card.getByText("Issued, usable and expiry times", { exact: true }).click();
    const label = card.getByText("Declared TTL", { exact: true });
    expect(await label.evaluate((node) => node.nextElementSibling?.textContent)).toBe(ttl);
    if (!("exp" in claims)) await expect(card.getByText("Expiring soon")).toBeHidden();
  }
});

test("QA-21 · identical audiences never override explicit service assignments", async ({ app }) => {
  const services = ["Web API", "Management API", "Reports API"];
  for (const name of services) await alias(app, name);
  const aud = "QA21_SHARED_AUDIENCE";
  await assign(app, ["Web API", "Management API"], { aud, iat: 0, exp: 60 });
  await expect(app.locator(".api-item").filter({ hasText: "Reports API" })).toContainText(
    "Unassigned",
  );
  await assign(app, ["Reports API"], { aud, iat: 0, exp: 120 });
  await expect(app.getByRole("region", { name: /^Session / })).toHaveCount(2);
  await expect(session(app, "A")).toContainText("Web API + Management API");
  await expect(session(app, "A")).not.toContainText("Reports API");
  await expect(session(app, "B")).toContainText("Reports API");
  await expect(app.locator(".api-item")).toHaveCount(3);
  for (const name of services) {
    await expect(app.locator(".api-item").filter({ hasText: name })).toContainText(
      name === "Reports API" ? "Session B" : "Session A",
    );
  }
  await expect(app.locator("main")).not.toContainText(aud);
});

test("QA-31 · packaged Demo distinguishes paths, session lifetime and storage scopes", async ({
  app,
}) => {
  await action(app, "Storage").click();
  await expect(app.getByText("Demo data only")).toBeVisible();
  await expect(app.getByRole("tab", { name: "Cookies" })).toHaveCount(0);
  await demo(app);
  await action(app, "Storage").click();
  const search = app.getByRole("searchbox", { name: "Filter by key" });
  await search.fill("qa_session");
  await expect(app.getByRole("button", { name: /qa_session/ })).toHaveCount(2);
  await action(app, "qa_session / Persistent cookie").click();
  const detail = app.getByRole("tabpanel");
  await expect(detail).toContainText("orion.example.test");
  await expect(detail).toContainText("Secure");
  await expect(detail).toContainText("HttpOnly");
  await expect(detail).toContainText("SameSite");
  await expect(detail).toContainText("Linked session A");
  await expect(detail).toContainText("UTC");
  await action(app, "Back to list").click();
  await action(app, "qa_session /web Persistent cookie").click();
  await expect(detail).toContainText("/web");
  await expect(detail).not.toContainText("Linked session");
  await action(app, "Back to list").click();
  await search.fill("");
  await action(app, "csrf_hint / Browser session").click();
  await expect(detail).toContainText("End of session");
  await expect(detail).not.toContainText("UTC");
  await app.getByRole("tab", { name: "Local" }).click();
  await action(app, "reports_access Origin").click();
  await expect(detail.getByText("Origin", { exact: true })).toBeVisible();
  await app.getByRole("tab", { name: "Session" }).click();
  await action(app, "web_access Tab and origin").click();
  await expect(detail.getByText("Tab and origin", { exact: true })).toBeVisible();
  await expect(detail).not.toContainText("HttpOnly");
});

async function simulateClipboard(page: Page) {
  // Replace the page's writer before any click. Keep only counters and comparison results.
  await page.evaluate(() => {
    const state = document.documentElement.dataset;
    state.calls = "0";
    state.accepted = "0";
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(text: string) {
          state.calls = String(Number(state.calls) + 1);
          state.matches = String(
            text === document.querySelector('[data-testid="export-preview"]')?.textContent,
          );
          if (state.blocked === "true") throw new Error("QA33_PRIVATE_ERROR");
          state.accepted = String(Number(state.accepted) + 1);
        },
      },
    });
  });
}

for (const kind of ["TIME", "HTTP"] as const) {
  test(`QA-33 · ${kind} requires a current JSON or prompt confirmation in MV3`, async ({ app }) => {
    const outgoing: string[] = [];
    // Chromium can request the packaged favicon just after the popup has finished loading.
    const icon = new URL("./icons/lab-32.png", app.url()).href;
    app.on("request", (request) => {
      if (request.method() === "GET" && request.url() === icon) return;
      outgoing.push(request.resourceType());
    });
    app.on("websocket", () => outgoing.push("socket"));
    await simulateClipboard(app);
    const state = app.locator("html");
    const preview = app.getByTestId("export-preview");
    const time = kind === "TIME";
    if (time) {
      await alias(app, "QA33_PRIVATE_ALIAS");
      await assign(app, ["QA33_PRIVATE_ALIAS"], {
        iat: 0,
        nbf: 5,
        exp: 60,
        sub: "QA33_PRIVATE_FIELD",
      });
      await action(app, "Simulate").click();
      await action(app, "At exp").click();
    } else {
      await demo(app);
      await action(app, "Simulator").click();
      await action(app, "HTTP").click();
      await app.getByRole("combobox", { name: "HTTP scenario" }).selectOption("REFRESH_OK");
      await action(app, "Run sequence").click();
    }
    await action(app, "Export").click();
    await action(app, "Preview JSON").click();
    const stale = await action(app, "Copy JSON").elementHandle();
    await action(app, "Simulator").click();
    const expected = time ? "IN_WINDOW" : "UNAUTHORIZED";
    await app.getByRole("combobox", { name: "Expected outcome" }).selectOption(expected);
    await action(app, time ? "Evaluate" : "Run sequence").click();
    await action(app, "Export").click();
    await action(app, "Preview JSON").click();
    const outcome = time ? "EXPIRED" : "REFRESHED";
    expect(JSON.parse(await preview.innerText())).toEqual({
      version: 1,
      attempt: 2,
      mode: "SIMULATION",
      serverEvidence: "NOT_OBSERVED",
      scenario: {
        version: 1,
        kind,
        targets: [1],
        input: time ? { nbfSec: 5, expSec: 60, atSec: 60 } : { preset: "REFRESH_OK" },
        expected,
        expectedSource: "USER",
      },
      outcome,
      events: time ? ["TIME_EVALUATED"] : ["HTTP_401", "REFRESH_200", "RETRY_200"],
      verdict: "FAIL",
    });
    await stale.evaluate((node) => (node as HTMLButtonElement).click());
    await action(app, "Cancel").click();
    await expect(state).toHaveAttribute("data-calls", "0");
    await action(app, "Preview JSON").click();
    await preview.evaluate((node) => {
      const report = JSON.parse(node.textContent ?? "");
      report.scenario.extra = "QA33_PRIVATE_FIELD";
      node.textContent = JSON.stringify(report);
    });
    await action(app, "Copy JSON").click();
    await expect(preview).toHaveCount(0);
    await expect(state).toHaveAttribute("data-calls", "0");

    await action(app, "Preview JSON").click();
    await action(app, "Copy JSON").click();
    await expect(state).toHaveAttribute("data-accepted", "1");
    await expect(state).toHaveAttribute("data-matches", "true");
    await action(app, "Preview AI prompt").click();
    const details = time
      ? "Start 5 s. Expiry 60 s. Evaluate at 60 s."
      : "Preset REFRESH_OK. Events in order are HTTP_401, REFRESH_200, RETRY_200.";
    await expect(preview).toHaveText(
      [
        "Review existing Playwright tests and project instructions before proposing changes.",
        "Reuse local fixtures and avoid duplicate coverage. Use only synthetic data.",
        `Scenario ${kind}. Target 1. ${details}`,
        `Expected ${expected} from USER. Simulator outcome ${outcome}.`,
        "No server evidence. Do not infer backend behaviour.",
        "Propose the smallest regression test and explain what remains unverified.",
      ].join("\n"),
    );
    await expect(state).toHaveAttribute("data-calls", "1");
    await action(app, "Copy prompt").click();
    await expect(state).toHaveAttribute("data-accepted", "2");
    await expect(state).toHaveAttribute("data-matches", "true");

    await state.evaluate((node) => {
      node.dataset.blocked = "true";
    });
    await action(app, "Preview AI prompt").click();
    await action(app, "Copy prompt").click();
    await expect(app.getByText(/Clipboard blocked/)).toBeVisible();
    await expect(state).toHaveAttribute("data-calls", "3");
    await expect(state).toHaveAttribute("data-accepted", "2");
    await expect(app.locator("body")).not.toContainText("QA33_PRIVATE");
    expect(outgoing).toEqual([]);
  });
}
