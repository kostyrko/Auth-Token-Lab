import { once } from "node:events";
import { createServer } from "node:http";
import { expect, type Page } from "@playwright/test";

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
/** Synthetic and unsigned. It could never sign in anywhere. */
export const sampleJwt = (claims: object) =>
  `${part({ alg: "none", typ: "JWT" })}.${part(claims)}.`;

/** A QA app stand-in. Every path answers, so each test decides which APIs exist. */
export async function startSite() {
  const server = createServer((request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Headers", "authorization");
    const api = request.url?.startsWith("/api/");
    response.setHeader("Content-Type", api ? "text/plain" : "text/html");
    response.end(api ? "ok" : "<!doctype html><title>QA app</title><h1>QA app</h1>");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    other: `http://localhost:${address.port}`,
    close: () => server[Symbol.asyncDispose](),
  };
}

export function callApi(site: Page, url: string, authorization?: string) {
  return site.evaluate(
    ([url, authorization]) =>
      fetch(url ?? "", authorization ? { headers: { Authorization: authorization } } : {}).then(
        (response) => response.text(),
      ),
    [url, authorization],
  );
}

/** Click the real toolbar action on one tab, which grants activeTab for its site. */
export async function openToolbar(app: Page, site: Page) {
  await site.bringToFront();
  const browser = app.context().browser();
  if (!browser) throw new Error("Missing Chromium instance");
  const cdp = await browser.newBrowserCDPSession();
  const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
  const target = targetInfos.find((item) => item.url === site.url());
  if (!target) throw new Error("Missing QA tab");
  await cdp.send("Extensions.triggerAction", {
    id: new URL(app.url()).hostname,
    targetId: target.targetId,
  });
  await cdp.detach();
  await expect.poll(() => popupTexts(app, "#api-list")).toHaveLength(1);
  await expect.poll(() => popupTexts(app, "#api-list > p")).not.toContain("Finding APIs…");
}

// The toolbar popup is not a Playwright page. Read and click it from another extension page.
export function popupTexts(app: Page, selector: string) {
  return app.evaluate((selector) => {
    const [view] = chrome.extension.getViews({ type: "popup" });
    return Array.from(view?.document.querySelectorAll(selector) ?? [], (node) =>
      (node.textContent ?? "").trim(),
    );
  }, selector);
}

export async function popupClick(app: Page, label: string) {
  await expect
    .poll(() =>
      app.evaluate((label) => {
        const [view] = chrome.extension.getViews({ type: "popup" });
        const button = Array.from(view?.document.querySelectorAll("button") ?? []).find(
          (item) => item.textContent?.trim() === label && !item.disabled,
        );
        button?.click();
        return !!button;
      }, label),
    )
    .toBe(true);
}

export async function openLinkedWindow(app: Page) {
  const opened = app.context().waitForEvent("page", { timeout: 5000 });
  await app.evaluate(() => {
    const [view] = chrome.extension.getViews({ type: "popup" });
    view?.document.querySelector<HTMLButtonElement>("#separate-window")?.click();
    view?.document.querySelector<HTMLButtonElement>("#continue")?.click();
  });
  return opened;
}
