import { test as base, expect, type Frame, type Page } from "@playwright/test";
import { expectedA, expectedB, groupsA, groupsB } from "./expected";
import type { Entry, Origins, Variant } from "./scenarios";
import { startFixtures } from "./server";

type Lab = { origins: Origins; log: Entry[] };
const test = base.extend<{ lab: Lab }>({
  lab: async ({ page }, use) => {
    const log: Entry[] = [];
    // Use a short real timer. Replacing the browser clock also replaces Resource Timing.
    const app = await startFixtures((entry) => log.push(entry), 1);
    const { origins } = app;
    const issues: string[] = [];
    page.on("pageerror", () => issues.push("page error"));
    page.on("console", (message) => {
      if (message.type() === "error") issues.push("console error");
    });
    page.on("request", (request) => {
      if (!Object.values(origins).includes(new URL(request.url()).origin)) {
        issues.push("unexpected origin");
      }
    });
    try {
      await use({ origins, log });
      expect(issues).toEqual([]);
      expect((await page.context().cookies()).length).toBe(0);
    } finally {
      await app.close();
    }
  },
});

async function ready(page: Page, count: number, entries = count, timeout = 5000) {
  await expect(page.getByRole("status")).toHaveAttribute("data-state", "ready", { timeout });
  await expect(page.locator("#count")).toHaveText(String(count));
  await expect(page.locator("#timings")).toHaveText(String(entries));
  await expect(page.locator('a[aria-current="page"]')).toHaveCount(1);
}

function records(variant: Variant, count: number) {
  return Array.from({ length: count }, (_, i) => ({ variant, step: i + 1 }));
}

type Expected = {
  step: number;
  origin: keyof Origins;
  path: string;
  initiator: string;
  group: string | null;
  frame: "main" | "child";
};

// Only exact, manually enumerated resources can match. Keep URLs out of failures.
async function observe(frame: Frame, origins: Origins, expected: readonly Expected[]) {
  const rows = expected.filter((row) => row.frame === (frame.parentFrame() ? "child" : "main"));
  const observed = await frame.evaluate(
    ({ origins, rows }) =>
      performance.getEntriesByType("resource").map((entry) => {
        const row = rows.find(
          (item) =>
            entry.name === origins[item.origin] + item.path &&
            (entry as PerformanceResourceTiming).initiatorType === item.initiator,
        );
        return { step: row?.step, group: row?.group };
      }),
    { origins, rows },
  );
  expect(observed.map(({ step }) => step)).toEqual(rows.map(({ step }) => step));
  const counts: Record<string, number> = {};
  for (const { group } of observed) {
    if (group) counts[group] = (counts[group] ?? 0) + 1;
  }
  return counts;
}

test("A waits for A5 and advances once without an outside click or extra traffic on reread", async ({
  page,
  lab,
}) => {
  const { origins, log } = lab;
  await page.goto(`${origins.O1}/a`);
  await ready(page, 5);
  expect(log).toEqual(records("a", 5));
  expect(await observe(page.mainFrame(), origins, expectedA.slice(0, 5))).toEqual(groupsA.initial);

  await page.evaluate(() => {
    window.dispatchEvent(new Event("atl:advance"));
    window.dispatchEvent(new Event("atl:advance"));
  });
  await expect(page.getByRole("status")).toHaveAttribute("data-state", "advanced");
  await expect(page.locator("#count")).toHaveText("6");
  await expect(page.locator("#timings")).toHaveText("6");
  await expect(page.getByRole("button")).toBeDisabled();
  for (let read = 0; read < 2; read++) {
    expect(await observe(page.mainFrame(), origins, expectedA)).toEqual(groupsA.afterA6);
  }
  expect(log).toEqual(records("a", 6));
});

test("A schedules its last request and reload starts a fresh document", async ({ page, lab }) => {
  await page.goto(`${lab.origins.O1}/a`);
  await ready(page, 5);
  const schedule = page.getByRole("button", { name: "Schedule A6 in 1s" });
  await schedule.click();
  await expect(schedule).toBeDisabled();
  await expect(page.getByRole("status")).toHaveAttribute("data-state", "scheduled");
  await expect(page.getByRole("status")).toHaveAttribute("data-state", "advanced");
  await expect(page.locator("#timings")).toHaveText("6");
  await page.reload();
  await ready(page, 5);
  await schedule.click();
  await page.getByRole("link", { name: "Empty" }).click();
  await ready(page, 0);
  expect(lab.log).toEqual([...records("a", 6), ...records("a", 5)]);
  await page.goBack();
  await ready(page, 5);
  await expect(schedule).toBeEnabled();
});

test("B isolates ports, versions and the child request, with scoped CORS", async ({
  page,
  lab,
  request,
}) => {
  const { origins, log } = lab;
  expect(new Set(Object.values(origins)).size).toBe(3);
  for (const origin of Object.values(origins))
    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  const target = origins.O2 + expectedB[1].path;
  const denied = await request.get(target, { headers: { Origin: origins.O3 } });
  expect(denied.status()).toBe(403);
  expect(denied.headers()["access-control-allow-origin"]).toBeUndefined();

  const [response] = await Promise.all([
    page.waitForResponse(target),
    page.goto(`${origins.O1}/b`),
  ]);
  await ready(page, 10, 9);
  expect(response.status()).toBe(200);
  expect(response.headers()["access-control-allow-origin"]).toBe(origins.O1);
  expect(response.headers()["access-control-allow-credentials"]).toBeUndefined();
  expect((await response.request().headerValue("cookie")) === null).toBe(true);
  expect(log).toEqual(records("b", 10));
  const counts = await observe(page.mainFrame(), origins, expectedB);
  expect(counts).toEqual(
    Object.fromEntries(Object.entries(groupsB).map(([id, g]) => [id, g.count])),
  );
  expect(Object.values(counts).reduce((sum, n) => sum + n, 0)).toBe(8);
  const frames = page.mainFrame().childFrames();
  expect(frames).toHaveLength(1);
  const [child] = frames;
  if (!child) throw new Error("Missing B10 frame");
  expect(await observe(child, origins, expectedB)).toEqual({});
});

test("navigation A to B replaces the timeline and preserves the server sequence", async ({
  page,
  lab,
}) => {
  await page.goto(`${lab.origins.O1}/a`);
  await ready(page, 5);
  await page.getByRole("link", { name: "Fixture B" }).click();
  await ready(page, 10, 9);
  await observe(page.mainFrame(), lab.origins, expectedB);
  expect(lab.log).toEqual([...records("a", 5), ...records("b", 10)]);
});

for (const variant of ["pilot-x", "pilot-y"] as const) {
  test(`${variant} repeats the intended service with A6 disabled`, async ({ page, lab }) => {
    await page.goto(`${lab.origins.O1}/${variant}`);
    await ready(page, 5);
    await expect(page.getByRole("button")).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("atl:advance")));
    const rows: Expected[] = expectedA.slice(0, 5);
    if (variant === "pilot-y") {
      rows[2] = { ...expectedA[2], group: "Reports", path: "/api/reports/monthly" };
    }
    const counts = await observe(page.mainFrame(), lab.origins, rows);
    expect(counts).toEqual(variant === "pilot-y" ? groupsA.pilotY : groupsA.initial);
    expect(lab.log).toEqual(records(variant, 5));
  });
}

test("redirect has two server hits and one resource named after the original request", async ({
  page,
  lab,
}) => {
  await page.goto(`${lab.origins.O1}/redirect`);
  await ready(page, 1);
  expect(lab.log).toEqual(records("redirect", 2));
  expect(
    await page.evaluate(() => {
      const [entry] = performance.getEntriesByType("resource");
      return entry?.name === `${location.origin}/api/web/start`;
    }),
  ).toBe(true);
});

test("empty and cleared documents have distinct server logs but no visible resources", async ({
  page,
  lab,
}) => {
  await page.goto(`${lab.origins.O1}/empty`);
  await ready(page, 0);
  expect(lab.log).toEqual([]);
  await page.getByRole("link", { name: "Cleared" }).click();
  await ready(page, 1, 0);
  expect(lab.log).toEqual(records("cleared", 1));
  expect(await page.evaluate(() => performance.getEntriesByType("resource").length)).toBe(0);
});

test("the enlarged timeline contains 520 fetches and all 21 groups in its last 500 entries", async ({
  page,
  lab,
}) => {
  await page.goto(`${lab.origins.O1}/limit`);
  await ready(page, 520, 520, 20_000);
  expect(lab.log).toEqual(records("limit", 520));
  const result = await page.evaluate((origins) => {
    const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    const last = resources.slice(-500).map((entry) => entry.name.split("/probe/")[0]);
    const combinations = new Set(last);
    const prefixes = [
      "web",
      "management",
      "reports",
      "v1/web",
      "v2/web",
      "v1/management",
      "v2/management",
    ];
    const known = Object.values(origins).flatMap((origin) =>
      prefixes.map((prefix) => `${origin}/api/${prefix}`),
    );
    const newest = [...new Set(last.reverse())];
    return {
      fetches: resources.filter((entry) => entry.initiatorType === "fetch").length,
      groups: combinations.size,
      allPresent: known.every((prefix) => combinations.has(prefix)),
      oldestIsReportsO3: newest.at(-1) === `${origins.O3}/api/reports`,
    };
  }, lab.origins);
  expect(result).toEqual({ fetches: 520, groups: 21, allPresent: true, oldestIsReportsO3: true });
});
