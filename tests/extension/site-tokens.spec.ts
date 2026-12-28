import { cpSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, type Page } from "@playwright/test";
import { action, powerSwitch, scenarioTest } from "../scenario-runner";
import { callApi, openLinkedWindow, openToolbar, sampleJwt, startSite } from "./qa-tab";

const now = () => Math.floor(Date.now() / 1000);
const jwt = (name: string, extra: object = {}) =>
  sampleJwt({ aud: name, roles: ["viewer"], exp: now() + 3600, ...extra });
const card = (view: Page) => view.getByRole("region", { name: "Tokens saved by this site" });
const entry = (view: Page, name: string) =>
  card(view)
    .locator(".latest-api")
    .filter({ has: view.getByRole("button", { name, exact: true }) });

const test = scenarioTest.extend<{ qa: { site: Page; view: Page; origin: string } }>({
  qa: async ({ app }, use) => {
    const fixture = await startSite();
    try {
      await app.context().setOffline(false);
      const site = await app.context().newPage();
      await site.goto(`${fixture.origin}/app`);
      await callApi(site, `${fixture.origin}/api/web/a`);
      await openToolbar(app, site);
      const view = await openLinkedWindow(app);
      await expect(view.getByText("Linked to original tab", { exact: true })).toBeVisible();
      await use({ site, view, origin: fixture.origin });
    } finally {
      await fixture.close();
    }
  },
});

/** Pick a new value, review it and confirm. */
async function change(view: Page, choice: string, confirm: string, value?: string) {
  await card(view).getByText("Replace or remove", { exact: true }).click();
  await card(view).getByRole("combobox", { name: "New value" }).selectOption({ label: choice });
  if (value) await card(view).getByLabel("Test token", { exact: true }).fill(value);
  await action(view, "Review change").click();
  await action(view, confirm).click();
}

test("tokens in site storage are found, replaced, broken, removed and restored", async ({ qa }) => {
  const { site, view, origin } = qa;
  const first = jwt("web");
  const user = JSON.stringify({
    access_token: first,
    refresh_token: "TEST_REFRESH",
    token_type: "Bearer",
    expires_at: 1800000000,
    profile: { email: "PERSON_MARKER" },
  });
  const nested = JSON.stringify({ auth: JSON.stringify({ accessToken: "TEST_NESTED" }) });
  await site.evaluate(
    ([first, user, nested]) => {
      localStorage.setItem("access_token", `Bearer ${first}`);
      localStorage.setItem("theme", "dark-and-stormy");
      localStorage.setItem("csrfToken", "TEST_CSRF_VALUE");
      sessionStorage.setItem("oidc.user", user ?? "");
      localStorage.setItem("persist:root", nested ?? "");
    },
    [first, user, nested],
  );
  await action(view, "Enable on this tab").click();
  await expect(view.getByText("Waiting for a request.")).toBeVisible();
  await callApi(site, `${origin}/api/web/a`, `Bearer ${first}`);
  await action(view, "Storage").click();
  await expect(card(view)).toContainText("Nothing changes");
  await action(view, "Find tokens").click();
  await expect(card(view).locator(".latest-api .token-selector")).toHaveText([
    "access_token",
    "persist:root › auth › accessToken",
    "oidc.user › access_token",
    "oidc.user › refresh_token",
  ]);
  await expect(entry(view, "access_token")).toContainText("Sent to Web API");
  await expect(card(view)).not.toContainText(/PERSON_MARKER|TEST_/);

  // Reviewing and cancelling changes nothing.
  const read = (area: "localStorage" | "sessionStorage", key: string) =>
    site.evaluate(([area, key]) => window[area as "localStorage"].getItem(key ?? ""), [area, key]);
  await action(view, "oidc.user › access_token").click();
  await expect(card(view).getByText("JWT claims", { exact: true })).toBeVisible();
  await card(view).getByText("Replace or remove", { exact: true }).click();
  await card(view)
    .getByLabel("Test token", { exact: true })
    .fill(jwt("web", { roles: ["admin"] }));
  await action(view, "Review change").click();
  await expect(card(view).getByRole("region", { name: "What will change" })).toContainText("admin");
  await expect(card(view)).toContainText("Only this tab uses this value.");
  await action(view, "Cancel").click();
  expect(await read("sessionStorage", "oidc.user")).toBe(user);

  // Only the chosen field changes, and Undo restores the exact original text.
  await action(view, "oidc.user › access_token").click();
  await action(view, "oidc.user › access_token").click();
  await change(view, "Paste a token", "Replace token", "Bearer TEST_REPLACED");
  await expect(card(view)).toContainText("Replaced · Session storage · oidc.user");
  expect(JSON.parse((await read("sessionStorage", "oidc.user")) ?? "")).toEqual({
    ...JSON.parse(user),
    access_token: "TEST_REPLACED",
  });
  await action(view, "Undo the change to oidc.user").click();
  await expect(card(view).getByRole("region", { name: "Your changes" })).toHaveCount(0);
  expect(await read("sessionStorage", "oidc.user")).toBe(user);

  await action(view, "persist:root › auth › accessToken").click();
  await change(view, "Latest token sent to Web API", "Replace token");
  await expect(card(view)).toContainText("Replaced · Local storage · persist:root");
  expect(JSON.parse(JSON.parse((await read("localStorage", "persist:root")) ?? "").auth)).toEqual({
    accessToken: first,
  });

  // A broken signature keeps the claims and the prefix. The saved value is still a JWT.
  await action(view, "access_token").click();
  await change(view, "The same token with a broken signature", "Replace token");
  await expect(card(view)).toContainText("Replaced · Local storage · access_token");
  const broken = (await read("localStorage", "access_token")) ?? "";
  expect(broken).not.toBe(`Bearer ${first}`);
  expect(broken.split(".").slice(0, 2)).toEqual(`Bearer ${first}`.split(".").slice(0, 2));

  // The app wins if it changes the entry first.
  await site.evaluate(() => localStorage.setItem("access_token", "TEST_RENEWED_BY_APP"));
  await action(view, "Undo the change to access_token").click();
  await expect(view.locator("#notice")).toContainText("The app changed this entry");
  expect(await read("localStorage", "access_token")).toBe("TEST_RENEWED_BY_APP");

  await action(view, "oidc.user › refresh_token").click();
  await change(view, "Remove this field", "Remove token");
  await expect(card(view)).toContainText("Removed · Session storage · oidc.user");
  expect(JSON.parse((await read("sessionStorage", "oidc.user")) ?? "")).not.toHaveProperty(
    "refresh_token",
  );

  await action(view, "History").click();
  await expect(view.locator("body")).toContainText("SITE_CHANGED");
  await expect(view.locator("body")).not.toContainText(/TEST_|access_token|oidc/);
});

test("a token can be added by name, survives a reload and is undone afterwards", async ({ qa }) => {
  const { site, view } = qa;
  await action(view, "Storage").click();
  await action(view, "Find tokens").click();
  await expect(card(view)).toContainText("No tokens found");
  await card(view).getByText("Open or add an entry by name").click();
  await card(view).getByLabel("Entry name", { exact: true }).fill("qa_token");
  await action(view, "Open entry").click();
  await expect(card(view)).toContainText("This entry isn’t there now.");
  await card(view).getByLabel("Test token", { exact: true }).fill("TEST_ADDED");
  await action(view, "Review change").click();
  await action(view, "Create entry").click();
  await expect(card(view)).toContainText("Added · Local storage · qa_token");
  expect(await site.evaluate(() => localStorage.getItem("qa_token"))).toBe("TEST_ADDED");

  // The reload was asked for here, so the window links to the same tab again by itself.
  const loaded = site.waitForEvent("load");
  await action(view, "Reload the QA page").click();
  await loaded;
  await expect(view.getByText("Linked to original tab", { exact: true })).toBeVisible();
  await expect(card(view)).toContainText("Added · Local storage · qa_token");
  await action(view, "Undo the change to qa_token").click();
  await expect(card(view).getByRole("region", { name: "Your changes" })).toHaveCount(0);
  expect(await site.evaluate(() => localStorage.length)).toBe(0);
  await action(view, "Finish").click();
  await expect(action(view, "Find tokens")).toBeVisible();
});

test("tokens in IndexedDB are listed and read, and nothing there changes", async ({ qa }) => {
  const { site, view, origin } = qa;
  const saved = jwt("firebase");
  // The shape Firebase uses, next to values that are not tokens and a key that can't be used.
  await site.evaluate(async (saved) => {
    const open = (name: string, version: number, store: string, keyPath?: string) =>
      new Promise<IDBDatabase>((resolve, reject) => {
        const work = indexedDB.open(name, version);
        work.onupgradeneeded = () =>
          work.result.createObjectStore(store, keyPath ? { keyPath } : {});
        work.onsuccess = () => resolve(work.result);
        work.onerror = () => reject(work.error);
      });
    const auth = await open("firebaseLocalStorageDb", 3, "firebaseLocalStorage", "fbase_key");
    const cache = await open("cache", 1, "items");
    const put = auth.transaction("firebaseLocalStorage", "readwrite");
    put.objectStore("firebaseLocalStorage").put({
      fbase_key: "authUser",
      value: {
        email: "PERSON_MARKER",
        stsTokenManager: { accessToken: saved, expirationTime: 1800000000000 },
      },
    });
    await new Promise((resolve) => {
      put.oncomplete = resolve;
    });
    const more = cache.transaction("items", "readwrite");
    const items = more.objectStore("items");
    items.put(new Date(0), 1);
    items.put({ title: "Not a token" }, 2);
    items.put(JSON.stringify({ session: { refresh_token: "TEST_REFRESH" } }), 3);
    items.put({ access_token: "TEST_HIDDEN" }, [1, 2]);
    await new Promise((resolve) => {
      more.oncomplete = resolve;
    });
    auth.close();
  }, saved);
  await powerSwitch(view).click();
  await expect(view.getByText("Waiting for a request.")).toBeVisible();
  await callApi(site, `${origin}/api/web/a`, `Bearer ${saved}`);
  await action(view, "Storage").click();
  await action(view, "Find tokens").click();
  const firebase =
    "firebaseLocalStorageDb › firebaseLocalStorage › authUser › value › stsTokenManager › accessToken";
  await expect(card(view).locator(".latest-api .token-selector")).toHaveText([
    "cache › items › 3 › session › refresh_token",
    firebase,
  ]);
  await expect(entry(view, firebase)).toContainText("IndexedDB · Sent to Web API");
  await expect(card(view)).not.toContainText(/PERSON_MARKER|TEST_/);
  await action(view, firebase).click();
  await expect(card(view).getByText("JWT claims", { exact: true })).toBeVisible();
  await expect(card(view)).toContainText("Read only.");
  await expect(card(view).getByText("Replace or remove", { exact: true })).toHaveCount(0);
  // The worker refuses a change too, whatever a view asks for.
  const refused = await view.evaluate(async () => {
    const { site } = await chrome.storage.session.get("site");
    const { entries } = site as { entries: { id: string; store: string }[] };
    const id = entries.find((item) => item.store === "indexeddb")?.id;
    return chrome.runtime.sendMessage(["site-remove", id]);
  });
  expect(refused).toMatchObject({ result: "failed", changes: [] });
  // The app can still upgrade its databases, and the search created none.
  const after = await site.evaluate(async () => {
    const version = await new Promise((resolve, reject) => {
      const work = indexedDB.open("firebaseLocalStorageDb", 4);
      work.onsuccess = () => resolve(work.result.version);
      work.onblocked = reject;
    });
    return { version, names: (await indexedDB.databases()).map(({ name }) => name).sort() };
  });
  expect(after).toEqual({ version: 4, names: ["cache", "firebaseLocalStorageDb"] });
});

// Automation can't answer Chrome's permission prompt. This profile accepted it in an earlier
// run of a manifest copy. Afterwards the shipped package runs unchanged. Chrome gives back
// "cookies" without a new prompt, so its real button is tested. Turning the shortcut on is not.
test("cookies and the copy shortcut use their optional permissions and return them", async () => {
  using profile = mkdtempDisposableSync(join(tmpdir(), "atl-profile-"));
  using temp = mkdtempDisposableSync(join(tmpdir(), "atl-package-"));
  cpSync("dist", temp.path, { recursive: true });
  const file = join(temp.path, "manifest.json");
  const shipped = readFileSync(file, "utf8");
  const manifest = JSON.parse(shipped);
  const launch = async () => {
    const context = await chromium.launchPersistentContext(profile.path, {
      channel: "chromium",
      args: [`--disable-extensions-except=${temp.path}`, `--load-extension=${temp.path}`],
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    return { context, worker };
  };
  const { optional_permissions, ...rest } = manifest;
  writeFileSync(
    file,
    JSON.stringify({
      ...rest,
      permissions: [...manifest.permissions, ...optional_permissions],
      // Partitioned cookies are always Secure, so Chrome checks them against https.
      host_permissions: ["http://127.0.0.1/*", "https://127.0.0.1/*"],
    }),
  );
  await (await launch()).context.close();
  writeFileSync(file, shipped);

  const fixture = await startSite();
  const { context, worker } = await launch();
  try {
    await worker.evaluate(() => chrome.permissions.remove({ permissions: ["cookies"] }));
    const granted = () => worker.evaluate(() => chrome.permissions.getAll());
    expect((await granted()).permissions).not.toContain("cookies");
    const host = "127.0.0.1";
    const expires = now() + 7200;
    await context.addCookies([
      { name: "qa_session", value: "TEST_SESSION_COOKIE", domain: host, path: "/", httpOnly: true },
      {
        name: "refresh_token",
        value: "TEST_REFRESH_COOKIE",
        domain: host,
        path: "/auth",
        httpOnly: true,
        sameSite: "Strict",
        expires,
      },
      { name: "locale", value: "en-GB-oxendict", domain: host, path: "/" },
    ]);
    const app = await context.newPage();
    await app.goto(new URL("popup.html", worker.url()).href);
    const site = await context.newPage();
    await site.goto(`${fixture.origin}/app`);
    await openToolbar(app, site);
    const view = await openLinkedWindow(app);
    await action(view, "Storage").click();
    await action(view, "Find tokens").click();
    await expect(card(view)).toContainText("Cookies aren’t included yet");
    await action(view, "Include cookies").click();
    await expect(card(view).locator(".latest-api .token-selector")).toHaveText([
      "qa_session",
      "refresh_token",
    ]);
    const cookies = async () =>
      (await context.cookies()).sort((a, b) => (a.name < b.name ? -1 : 1));
    const before = await cookies();
    await action(view, "refresh_token").click();
    await expect(card(view)).toContainText("HttpOnly, hidden from page scripts");
    await change(view, "Paste a token", "Replace token", "TEST_NEW_REFRESH");
    await expect(card(view)).toContainText("Replaced · Cookie · refresh_token");
    expect((await cookies()).at(-1)).toEqual({ ...before.at(-1), value: "TEST_NEW_REFRESH" });
    await action(view, "Undo the change to refresh_token").click();
    await expect(card(view).getByRole("region", { name: "Your changes" })).toHaveCount(0);
    expect(await cookies()).toEqual(before);
    await action(view, "qa_session").click();
    await change(view, "Remove this entry", "Remove token");
    await expect(card(view)).toContainText("Removed · Cookie · qa_session");
    expect((await cookies()).map(({ name }) => name)).toEqual(["locale", "refresh_token"]);
    // Ending token reading must not take away the access that this undo needs.
    await action(view, "Tokens").click();
    await action(view, "Enable on this tab").click();
    await powerSwitch(view).click();
    await expect(action(view, "Enable on this tab")).toBeVisible();
    await action(view, "Storage").click();
    await action(view, "Undo the change to qa_session").click();
    await expect(card(view).getByRole("region", { name: "Your changes" })).toHaveCount(0);
    expect(await cookies()).toEqual(before);

    // A partitioned cookie can share its name with an ordinary one. Only the chosen one changes.
    const partitionKey = { topLevelSite: "http://127.0.0.1" };
    const partitioned = () =>
      worker.evaluate(async (partitionKey) => {
        const found = await chrome.cookies.getAll({ domain: "127.0.0.1", partitionKey });
        return found.filter((item) => item.partitionKey).map(({ name, value }) => [name, value]);
      }, partitionKey);
    await worker.evaluate(
      async ([own, elsewhere]) => {
        const cookie = {
          url: "https://127.0.0.1/",
          secure: true,
          sameSite: "no_restriction" as const,
        };
        await chrome.cookies.set({
          ...cookie,
          name: "chips_token",
          value: "TEST_CHIPS",
          partitionKey: own,
        });
        await chrome.cookies.set({
          ...cookie,
          name: "embed_token",
          value: "TEST_EMBED",
          partitionKey: elsewhere,
        });
      },
      [partitionKey, { topLevelSite: "https://other.example" }] as const,
    );
    expect(await partitioned()).toEqual([["chips_token", "TEST_CHIPS"]]);
    await action(view, "Find again").click();
    await expect(card(view).locator(".latest-api .token-selector")).toContainText(["chips_token"]);
    await expect(card(view)).not.toContainText("embed_token");
    await action(view, "chips_token").click();
    await expect(card(view)).toContainText("Partitioned, for this site as the page you open");
    await change(view, "Paste a token", "Replace token", "TEST_CHIPS_NEW");
    await expect(card(view)).toContainText("Replaced · Cookie · chips_token");
    expect(await partitioned()).toEqual([["chips_token", "TEST_CHIPS_NEW"]]);
    await action(view, "Undo the change to chips_token").click();
    await expect(card(view).getByRole("region", { name: "Your changes" })).toHaveCount(0);
    expect(await partitioned()).toEqual([["chips_token", "TEST_CHIPS"]]);
    await change(view, "Remove this entry", "Remove token");
    await expect(card(view)).toContainText("Removed · Cookie · chips_token");
    expect(await partitioned()).toEqual([]);
    await action(view, "Finish").click();
    await expect.poll(granted).toMatchObject({ origins: [] });
    expect((await granted()).permissions).not.toContain("cookies");

    // The shortcut. Playwright can't press browser-wide keys, so run what Chrome would run.
    const press = () =>
      worker.evaluate(() =>
        (globalThis as unknown as { copyLatest: () => Promise<boolean> }).copyLatest(),
      );
    await context.grantPermissions(["clipboard-read"], { origin: fixture.origin });
    const clipboard = async () => {
      await site.bringToFront();
      return site.evaluate(() => navigator.clipboard.readText());
    };
    await action(view, "Tokens").click();
    await action(view, "Enable on this tab").click();
    await expect(view.getByText("Waiting for a request.")).toBeVisible();
    await callApi(site, `${fixture.origin}/api/web/a`, "Bearer TEST_WEB_TOKEN");
    await callApi(site, `${fixture.origin}/api/reports/a`, "Bearer TEST_REPORTS_TOKEN");
    await view.getByText("Copy with a keyboard shortcut · On").click();
    // Two APIs and no choice yet, so there is nothing clear to copy.
    expect(await press()).toBe(false);
    await action(view, "Reports API").click();
    await expect.poll(press).toBe(true);
    expect(await clipboard()).toBe("TEST_REPORTS_TOKEN");
    await view.getByLabel("The shortcut copies").selectOption({ label: "Bearer and token" });
    await expect
      .poll(async () => (await press()) && (await clipboard()))
      .toBe("Bearer TEST_REPORTS_TOKEN");
    await site.reload();
    await expect(view.locator(".latest-detail")).toContainText("Use this API on the site again");
    expect(await press()).toBe(false);
    await callApi(site, `${fixture.origin}/api/reports/a`, "Bearer TEST_REPORTS_TOKEN");
    await expect.poll(press).toBe(true);

    // Automatic copy. It starts with the next new token of the chosen API, never with a repeat.
    const detail = view.locator(".latest-detail");
    await detail.getByText("Copy new tokens automatically").click();
    await action(view, "Turn on automatic copy").click();
    const status = view.getByRole("group", { name: "Automatic copy" });
    await expect(status).toContainText("on for Reports API");
    await expect(status).toContainText("The next new token goes to your clipboard");
    await status
      .getByLabel("Automatic copy and the shortcut use")
      .selectOption({ label: "Token only" });
    await expect(detail.getByText("Copy new tokens automatically")).toHaveCount(0);
    const badge = () =>
      worker.evaluate(async () => {
        const { capture } = await chrome.storage.session.get("capture");
        return chrome.action.getBadgeText({ tabId: (capture as { tabId: number }).tabId });
      });
    await expect.poll(badge).toBe("COPY");
    const earlier = "Bearer TEST_REPORTS_TOKEN";
    expect(await clipboard()).toBe(earlier);
    await callApi(site, `${fixture.origin}/api/reports/a`, "Bearer TEST_REPORTS_TOKEN");
    await callApi(site, `${fixture.origin}/api/web/a`, "Bearer TEST_WEB_NEW");
    await expect(view.locator(".latest-api").first()).toContainText("token changed 1 time");
    expect(await clipboard()).toBe(earlier);
    // It works while no extension window is in front, and after the choice moves elsewhere.
    await action(view, "Web API").click();
    await callApi(site, `${fixture.origin}/api/reports/a`, "Bearer TEST_REPORTS_NEW");
    await expect.poll(clipboard).toBe("TEST_REPORTS_NEW");
    await expect(status).toContainText(/Copied token #\d+ at /);
    await expect.poll(badge).toBe("COPY");
    await action(view, "Turn off automatic copy").click();
    await expect(status).toHaveCount(0);
    await expect.poll(badge).toBe("ON");
    await callApi(site, `${fixture.origin}/api/reports/a`, "Bearer TEST_REPORTS_LAST");
    await expect(view.getByText(/^Recent token changes \(5\)$/)).toBeVisible();
    expect(await clipboard()).toBe("TEST_REPORTS_NEW");
    // Turning off the shortcut returns the permission, so it must end automatic copy as well.
    await view.locator(".latest-detail").getByText("Copy new tokens automatically").click();
    await action(view, "Turn on automatic copy").click();
    await expect(status).toContainText("on for Web API");

    // The reload drew the view again, with its sections closed.
    await view.getByText("Copy with a keyboard shortcut · On").click();
    await action(view, "Turn off shortcut").click();
    await expect(action(view, "Turn on shortcut")).toBeVisible();
    await expect(status).toHaveCount(0);
    expect(await press()).toBe(false);
    await expect.poll(async () => (await granted()).permissions).not.toContain("clipboardWrite");
  } finally {
    await context.close();
    await fixture.close();
  }
});
