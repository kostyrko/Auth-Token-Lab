import type { Target } from "./gate";

export type StorageType = "local" | "session";
type EntryRequest = {
  store: StorageType;
  key: string;
  nonce: string;
  action: "preview" | "remove";
};
type Preview = { origin: string; present: boolean };
type Removal = "removed" | "stale" | "unconfirmed";
type EntryResult = Preview | Removal | null;
type Guard = {
  nonce: string;
  store: StorageType;
  origin: string;
  key: string;
  index: number;
  length: number;
  expires: number;
  discard: () => void;
};

// Chrome serialises this function alone. Only the requested key's presence
// and origin can leave the document. Never retrieve a stored value.
function checkEntry(request: EntryRequest): EntryResult {
  try {
    if (
      window.top !== window ||
      !/^https?:$/.test(location.protocol) ||
      !location.origin ||
      location.origin === "null" ||
      (request.store !== "local" && request.store !== "session") ||
      !request.key
    )
      return null;
    const site = window as Window & { __atlEntry?: Guard };
    const previous = site.__atlEntry;
    const store = request.store === "local" ? window.localStorage : window.sessionStorage;
    function indexOfKey() {
      const length = store.length;
      for (let i = 0; i < length; i++) {
        if (store.key(i) === request.key) return i;
      }
      return -1;
    }

    if (request.action === "remove") {
      if (!previous || previous.nonce !== request.nonce) return "stale";
      previous.discard();
      if (
        previous.expires <= Date.now() ||
        previous.origin !== location.origin ||
        previous.store !== request.store ||
        previous.key !== request.key ||
        previous.length !== store.length ||
        store.key(previous.index) !== request.key
      )
        return "stale";
      store.removeItem(request.key);
      return indexOfKey() === -1 ? "removed" : "unconfirmed";
    }
    if (request.action !== "preview") return null;
    previous?.discard();
    const origin = location.origin;
    const index = indexOfKey();
    if (index < 0) return { origin, present: false };

    // Storage events cover other documents. A same-page value update can
    // leave the key in place without firing an event here.
    function changed(event: StorageEvent) {
      if (event.storageArea === store && (event.key === null || event.key === request.key))
        discard();
    }
    function discard() {
      window.clearTimeout(timer);
      window.removeEventListener("storage", changed);
      window.removeEventListener("pagehide", discard);
      if (site.__atlEntry?.discard === discard) delete site.__atlEntry;
    }
    const timer = window.setTimeout(discard, 30_000);
    site.__atlEntry = {
      nonce: request.nonce,
      store: request.store,
      key: request.key,
      origin,
      index,
      length: store.length,
      expires: Date.now() + 30_000,
      discard,
    };
    window.addEventListener("storage", changed);
    window.addEventListener("pagehide", discard);
    return { origin, present: true };
  } catch {
    return null;
  }
}

export async function previewEntry(
  target: Target,
  store: StorageType,
  key: string,
  isCurrent: () => boolean,
) {
  const { tabId, windowId, documentId } = target;
  const nonce = crypto.randomUUID();
  async function run(action: EntryRequest["action"]) {
    if (!isCurrent()) return "stale";
    const tab = await chrome.tabs.get(tabId);
    if (!isCurrent() || tab.id !== tabId || tab.windowId !== windowId || tab.status === "loading")
      return "stale";
    const frames = await chrome.scripting.executeScript({
      target: { tabId, documentIds: [documentId] },
      world: "ISOLATED",
      func: checkEntry,
      args: [{ action, store, key, nonce }],
    });
    const frame = frames[0];
    if (
      !isCurrent() ||
      frames.length !== 1 ||
      frame?.frameId !== 0 ||
      frame.documentId !== documentId
    )
      return null;
    return frame.result;
  }
  try {
    const result = await run("preview");
    if (
      !result ||
      typeof result !== "object" ||
      Object.keys(result).length !== 2 ||
      typeof result.origin !== "string" ||
      typeof result.present !== "boolean"
    )
      return null;
    const url = new URL(result.origin);
    if (!/^https?:$/.test(url.protocol) || url.origin !== result.origin) return null;
    let active = result.present;
    return {
      origin: url.origin,
      present: result.present,
      cancel() {
        active = false;
      },
      async remove(): Promise<Removal> {
        if (!active) return "stale";
        active = false;
        const outcome = await run("remove").catch(() => null);
        return outcome === "removed" || outcome === "stale" ? outcome : "unconfirmed";
      },
    };
  } catch {
    return null;
  }
}
