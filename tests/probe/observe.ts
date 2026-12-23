// ATL-034 · Which API requests can a tab-scoped grant observe? Synthetic values only.
// The probe packages its own minimal worker and prints synthetic values only.
// Finding: a listener added before the toolbar grant sees nothing on that site. It works
// once it is registered again after the grant, so public/capture.js does that on Enable.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const worker = `
const seen = [];
globalThis.seen = seen;
function log(kind) {
  return (d) => {
    const auth = d.requestHeaders.find((h) => h.name.toLowerCase() === "authorization");
    seen.push([kind, d.tabId, new URL(d.url).host + new URL(d.url).pathname, auth?.value ?? "none", d.documentId ?? "", d.type]);
  };
}
const filter = { urls: ["http://*/*", "https://*/*"], types: ["xmlhttprequest"] };
const listener = log("plain");
globalThis.arm = () => {
  chrome.webRequest.onSendHeaders.removeListener(listener);
  chrome.webRequest.onSendHeaders.addListener(listener, filter, ["requestHeaders"]);
};
arm();
`;

function pack(hosts: string[]) {
  const directory = mkdtempSync(join(tmpdir(), "atl-observe-"));
  writeFileSync(
    join(directory, "manifest.json"),
    JSON.stringify({
      manifest_version: 3,
      name: "ATL observe probe",
      version: "0.0.1",
      background: { service_worker: "worker.js" },
      action: { default_popup: "popup.html" },
      permissions: ["activeTab", "scripting", "webRequest"],
      host_permissions: hosts,
    }),
  );
  writeFileSync(join(directory, "worker.js"), worker);
  writeFileSync(join(directory, "popup.html"), "<!doctype html><title>probe</title>");
  return directory;
}

const server = createServer((request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "authorization");
  response.setHeader("Cache-Control", "no-store");
  if (request.url === "/sw.js") {
    response.setHeader("Content-Type", "text/javascript");
    response.end(
      "self.addEventListener('fetch',(e)=>{if(e.request.url.includes('/api/'))e.respondWith(fetch(e.request))});self.addEventListener('activate',(e)=>e.waitUntil(clients.claim()));self.skipWaiting()",
    );
    return;
  }
  response.setHeader("Content-Type", "text/html");
  response.end("<!doctype html><title>site</title>");
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const address = server.address();
if (!address || typeof address === "string") throw new Error("Missing port");
const site = `http://127.0.0.1:${address.port}`;
const other = `http://localhost:${address.port}`;

for (const hosts of [[], ["http://localhost/*"]]) {
  const directory = pack(hosts);
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    args: [`--load-extension=${directory}`, `--disable-extensions-except=${directory}`],
  });
  try {
    const background = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const id = new URL(background.url()).hostname;
    const drain = async (label: string) => {
      await new Promise((done) => setTimeout(done, 300));
      const rows = await background.evaluate(() =>
        (globalThis as unknown as { seen: unknown[][] }).seen.splice(0).map((row) => row.join(" ")),
      );
      console.log(`\n[hosts ${hosts.length}] ${label}`);
      for (const row of rows) console.log("  ", row);
      if (!rows.length) console.log("   nothing observed");
    };
    const page = await context.newPage();
    await page.goto(site);
    const call = (url: string, value: string) =>
      page.evaluate(
        ([url, value]) =>
          fetch(url ?? "", { headers: { Authorization: `Bearer ${value}` } }).then(() => {}),
        [url, value],
      );
    await call(`${site}/api/web/before`, "TEST_BEFORE");
    await drain("before the toolbar action");
    await page.bringToFront();
    const browser = context.browser();
    if (!browser) throw new Error("Missing browser");
    const cdp = await browser.newBrowserCDPSession();
    const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
    const target = targetInfos.find((item) => item.url.startsWith(site));
    if (!target) throw new Error("Missing tab");
    await cdp.send("Extensions.triggerAction", { id, targetId: target.targetId });
    await call(`${site}/api/web/early`, "TEST_EARLY");
    await drain("after the action, listener not registered again");
    await background.evaluate(() => (globalThis as unknown as { arm: () => void }).arm());
    await call(`${site}/api/web/one`, "TEST_A");
    await page.evaluate(
      (url) =>
        new Promise<void>((done) => {
          const xhr = new XMLHttpRequest();
          xhr.open("GET", url);
          xhr.setRequestHeader("Authorization", "Bearer TEST_XHR");
          xhr.onload = () => done();
          xhr.send();
        }),
      `${site}/api/web/xhr`,
    );
    await drain("same origin after the action");
    await call(`${other}/api/reports/one`, "TEST_B");
    await drain("other origin");
    const second = await context.newPage();
    await second.goto(`${site}/second`);
    await second.evaluate(
      (url) => fetch(url, { headers: { Authorization: "Bearer TEST_OTHER_TAB" } }).then(() => {}),
      `${site}/api/web/two`,
    );
    await drain("another tab of the same site");
    await page.reload();
    await call(`${site}/api/web/reloaded`, "TEST_RELOAD");
    await drain("after a reload");
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js");
      if (!navigator.serviceWorker.controller)
        await new Promise((done) =>
          navigator.serviceWorker.addEventListener("controllerchange", done),
        );
    });
    await call(`${site}/api/web/sw`, "TEST_SW");
    await drain("through a page service worker");
    await page.goto(`${other}/elsewhere`);
    await page.goto(site);
    await call(`${site}/api/web/returned`, "TEST_RETURN");
    await drain("after leaving the site and coming back");
  } finally {
    await context.close();
    rmSync(directory, { recursive: true, force: true });
  }
}
await new Promise((done) => server.close(done));
