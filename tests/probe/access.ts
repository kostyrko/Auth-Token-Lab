// ATL-039 and ATL-040 · What do cookies, storage and the clipboard need? Synthetic values only.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

function pack(permissions: string[], hosts: string[]) {
  const directory = mkdtempSync(join(tmpdir(), "atl-access-"));
  const files = {
    "manifest.json": JSON.stringify({
      manifest_version: 3,
      name: "ATL access probe",
      version: "0.0.1",
      background: { service_worker: "worker.js" },
      action: { default_popup: "popup.html" },
      permissions: ["activeTab", "scripting", "storage", "offscreen", ...permissions],
      host_permissions: hosts,
      commands: { "copy-latest": { suggested_key: { default: "Alt+Shift+C" }, description: "x" } },
    }),
    "worker.js": "chrome.commands.onCommand.addListener((name) => { globalThis.command = name; });",
    "popup.html": "<!doctype html><title>probe</title>",
    "copy.html": '<!doctype html><textarea></textarea><script src="copy.js"></script>',
    "copy.js": `chrome.runtime.onMessage.addListener((text, _, reply) => {
      const field = document.querySelector("textarea");
      field.value = text; field.select();
      reply(document.execCommand("copy"));
    });`,
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(directory, name), text);
  return directory;
}

const server = createServer((_, response) => {
  response.setHeader("Set-Cookie", [
    "qa_session=TEST_COOKIE; HttpOnly; Path=/",
    "refresh=TEST_REFRESH; HttpOnly; Path=/auth",
  ]);
  response.setHeader("Content-Type", "text/html");
  response.end("<!doctype html><title>site</title>");
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const address = server.address();
if (!address || typeof address === "string") throw new Error("Missing port");
const site = `http://127.0.0.1:${address.port}`;

async function probe(permissions: string[], hosts: string[]) {
  const directory = pack(permissions, hosts);
  const label = `[${[...permissions, ...hosts].join(" ") || "base"}]`;
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    args: [`--load-extension=${directory}`, `--disable-extensions-except=${directory}`],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const page = await context.newPage();
    await page.goto(`${site}/app`);
    await page.evaluate(() => localStorage.setItem("token", "TEST_LOCAL"));
    const browser = context.browser();
    if (!browser) throw new Error("Missing browser");
    const cdp = await browser.newBrowserCDPSession();
    const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
    const target = targetInfos.find((item) => item.url.startsWith(site));
    if (!target) throw new Error("Missing tab");
    await cdp.send("Extensions.triggerAction", {
      id: new URL(worker.url()).hostname,
      targetId: target.targetId,
    });
    const result = await worker.evaluate(async (site) => {
      const [tab] = await chrome.tabs.query({ url: `${site}/*` });
      const all = await chrome.tabs.query({});
      const id = tab?.id ?? all.find((item) => item.url?.startsWith(site))?.id ?? 0;
      const attempt = (work: () => Promise<unknown>) => work().catch((e) => String(e.message));
      return {
        storage: await attempt(() =>
          chrome.scripting
            .executeScript({ target: { tabId: id }, func: () => localStorage.getItem("token") })
            .then((frames) => frames[0]?.result),
        ),
        cookies: await attempt(async () =>
          (await chrome.cookies.getAll({ url: `${site}/app` })).map((c) => c.name).join(),
        ),
        byDomain: await attempt(async () =>
          (await chrome.cookies.getAll({ domain: "127.0.0.1" })).map((c) => c.name).join(),
        ),
        shortcut: (await chrome.commands.getAll()).find((c) => c.name === "copy-latest")?.shortcut,
        copied: await attempt(async () => {
          await chrome.offscreen.createDocument({
            url: "copy.html",
            reasons: ["CLIPBOARD" as chrome.offscreen.Reason],
            justification: "probe",
          });
          return chrome.runtime.sendMessage("TEST_COPIED");
        }),
      };
    }, site);
    await context.grantPermissions(["clipboard-read"], { origin: site });
    await page.bringToFront();
    const pasted = await page.evaluate(() => navigator.clipboard.readText()).catch(String);
    console.log(label, JSON.stringify({ ...result, pasted }));
  } finally {
    await context.close();
    rmSync(directory, { recursive: true, force: true });
  }
}
await probe([], []);
await probe(["cookies"], []);
await probe(["cookies"], ["http://127.0.0.1/*"]);
await probe(["clipboardWrite"], []);
await new Promise((done) => server.close(done));
