// Records which Bearer token each API was last sent, for one tab the tester enables.
//
// - Nothing is read until a view asks to start. One tab and one site at a time.
// - storage.session is held in memory, is closed to web pages and ends with the browser.
//   It lets the worker sleep without losing the latest token. Nothing is written to disk.
// - Only a Bearer value is kept. Other schemes, such as Basic, are counted and discarded.
// - A value leaves this file only when an extension view asks for that one token.
const captureKey = "capture";
const captureLimit = { apis: 20, changes: 10, value: 16 * 1024, idle: 60 * 60 * 1000 };
const captureFilter = { urls: ["http://*/*", "https://*/*"], types: ["xmlhttprequest"] };
const assetPath =
  /\.(?:a?png|webp|gif|jpe?g|avif|ico|bmp|tiff?|svgz?|css|[cm]?js|wasm|woff2?|tt[fc]|ot[fc]|eot|map)$/i;

let capture = null;
const captureReady = chrome.storage.session.get(captureKey).then(
  (saved) => {
    capture ??= saved[captureKey] ?? null;
  },
  () => {},
);

const opaqueId = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) =>
    part.toString(16).padStart(8, "0"),
  ).join("");
const isActive = () => capture?.status === "on" || capture?.status === "away";

function siteOf(url) {
  try {
    const { protocol, host, hostname, origin } = new URL(url);
    return /^https?:$/.test(protocol)
      ? { host, origin, pattern: `${protocol}//${hostname}/*` }
      : null;
  } catch {
    return null;
  }
}

function saveCapture() {
  return chrome.storage.session.set({ [captureKey]: capture }).catch(() => {});
}

function showBadge() {
  if (!capture?.tabId) return;
  // COPY stays visible for as long as new tokens can replace the clipboard by themselves.
  const text = !isActive() ? "" : capture.auto?.on ? "COPY" : "ON";
  const title = {
    "": "Auth Token Lab",
    ON: "Auth Token Lab · Reading API tokens on this tab",
    COPY: "Auth Token Lab · Reading API tokens on this tab and copying new ones",
  }[text];
  const { tabId } = capture;
  // The tab can close first. A missing badge must never stop the clean-up.
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  chrome.action.setTitle({ tabId, title }).catch(() => {});
}

// The same rules as addressPath in src/platform/chrome/read.ts. Keep the first word that names
// a service, with a prefix such as /api/v2. Never keep a query, a number or an e-mail address.
function addressPath(pathname) {
  const parts = [];
  for (const part of pathname.split("/").filter(Boolean).slice(0, 6)) {
    const prefix = /^(?:apis?|rest|gateway|services?|v\d{1,2}(?:\.\d{1,2})?)$/i.test(part);
    const plain =
      prefix || (part.length <= 24 && /^(?:oauth2|[a-z]+(?:[-_][a-z]+){0,3})$/i.test(part));
    parts.push(plain ? part.toLowerCase() : "{id}");
    if (plain && !prefix) break;
  }
  while (parts.length > 1 && parts.at(-1) === "{id}") parts.pop();
  return parts.map((part) => `/${part}`).join("");
}
function identify(address) {
  const { origin, host, pathname } = new URL(address);
  if (assetPath.test(pathname)) return null;
  const path = addressPath(pathname);
  const known = /^\/api\/(?:(v1|v2)\/)?(web|management|reports)(?:\/|$)/.exec(pathname);
  if (known) {
    const rule = { web: "Web", management: "Management", reports: "Reports" }[known[2]];
    return { origin, host, rule, version: known[1] ?? "", path };
  }
  return { origin, host, rule: "Candidate", version: "", path };
}

function findApi(address) {
  const found = identify(address);
  if (!found) return null;
  const same = (api) =>
    ["origin", "rule", "version", "path"].every((field) => api[field] === found[field]);
  const existing = capture.apis.find(same);
  if (existing) return existing;
  if (capture.apis.length >= captureLimit.apis) {
    // Make room by dropping the quietest API that never sent a token. Otherwise say so.
    const spare = capture.apis
      .filter((api) => !api.token && api.id !== capture.selected)
      .sort((a, b) => a.last - b.last)[0];
    if (!spare) {
      capture.limited = true;
      return null;
    }
    capture.apis.splice(capture.apis.indexOf(spare), 1);
  }
  const api = {
    ...found,
    id: opaqueId(),
    ordinal: ++capture.ordinal,
    count: 0,
    last: 0,
    token: null,
    fresh: false,
    changes: 0,
    other: false,
    // The last call, without its query. Leaves the worker only for a cURL command.
    call: null,
  };
  capture.apis.push(api);
  return api;
}

function dropUnused() {
  const used = new Set([...capture.recent, ...capture.apis.map((api) => api.token)]);
  for (const id of Object.keys(capture.tokens)) if (!used.has(id)) delete capture.tokens[id];
}

// The reload signal can arrive after the first request of the new page. Keep that one.
function staleTokens(before = Number.POSITIVE_INFINITY) {
  for (const api of capture.apis) if (api.last <= before) api.fresh = false;
}

// "Get a new token" reloads the page. Only a request from the new page can answer it.
function noteRenewal(api, value, documentId) {
  const { renewal } = capture;
  if (!renewal || renewal.api !== api.id || documentId === renewal.documentId) return;
  if (value !== renewal.value) renewal.result = "new";
  else if (renewal.result === "waiting") renewal.result = "same";
}

function noteToken(api, value, time) {
  const current = capture.tokens[api.token];
  if (current && time < current.last) return;
  api.fresh = true;
  if (current?.value === value) {
    current.last = time;
    current.uses++;
    return;
  }
  const id = opaqueId();
  capture.tokens[id] = {
    id,
    api: api.id,
    ordinal: ++capture.changes,
    value,
    first: time,
    last: time,
    uses: 1,
  };
  api.token = id;
  api.changes++;
  capture.recent.unshift(id);
  capture.recent.length = Math.min(capture.recent.length, captureLimit.changes);
  dropUnused();
  return true;
}

async function observe(details) {
  await captureReady;
  if (!isActive()) return disarm();
  if (
    details.tabId !== capture.tabId ||
    details.method === "OPTIONS" ||
    details.documentLifecycle === "prerender" ||
    details.timeStamp < capture.since ||
    siteOf(details.initiator)?.host !== capture.host
  )
    return;
  if (Date.now() - capture.viewed > captureLimit.idle) return endCapture("idle");
  // Tokens seen before a reload stay visible, but need a new request before quick copy.
  if (details.frameId === 0 && details.documentId && details.documentId !== capture.documentId) {
    capture.documentId = details.documentId;
    staleTokens();
  }
  const api = findApi(details.url);
  let changed = false;
  if (api) {
    api.count++;
    api.last = Math.max(api.last, details.timeStamp);
    api.call = { method: details.method, path: new URL(details.url).pathname };
    const header = details.requestHeaders
      ?.find(({ name }) => name.toLowerCase() === "authorization")
      ?.value?.trim();
    const value = /^bearer +(\S+)$/i.exec(header ?? "")?.[1];
    if (value && value.length <= captureLimit.value) {
      changed = noteToken(api, value, details.timeStamp);
      noteRenewal(api, value, details.documentId);
    } else if (header) api.other = true;
  }
  const token = api?.token;
  await saveCapture();
  if (changed) await autoCopy(api.id, token);
}

function disarm() {
  chrome.webRequest.onSendHeaders.removeListener(observe);
}
// Chrome accepts this listener only after the tester has granted access to a page.
function arm() {
  disarm();
  chrome.webRequest.onSendHeaders.addListener(observe, captureFilter, ["requestHeaders"]);
}
// A sleeping worker must register at once, or the request that wakes it would be missed.
arm();

// Every host in this list was allowed for a task the tester started. None is needed once it
// ends. site-tokens.js adds a check here, because a cookie change can still need its site.
const hostChecks = [];
async function releaseHosts() {
  const needed = await Promise.all(hostChecks.map((check) => check()));
  if (needed.some(Boolean)) return;
  const { origins = [] } = await chrome.permissions.getAll().catch(() => ({}));
  if (origins.length) await chrome.permissions.remove({ origins }).catch(() => {});
}

async function endCapture(reason) {
  if (!capture) return;
  const { tabId, host } = capture;
  capture = { ...capture, status: "ended" };
  showBadge();
  disarm();
  capture = reason ? { status: "ended", reason, host, tabId } : null;
  await saveCapture();
  await releaseHosts();
}

async function startCapture(tabId, documentId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const site = tab?.url && siteOf(tab.url);
  if (!site) return false;
  if (isActive() || capture?.status === "paused") await endCapture();
  const now = Date.now();
  capture = {
    status: "on",
    tabId,
    documentId,
    ...site,
    since: now,
    viewed: now,
    ordinal: 0,
    changes: 0,
    limited: false,
    selected: null,
    apis: [],
    tokens: {},
    recent: [],
  };
  arm();
  showBadge();
  await saveCapture();
  return true;
}

// Follow the enabled tab, never the one the tester switches to.
async function checkTab(tabId, reloaded) {
  await captureReady;
  if (!capture || capture.tabId !== tabId || capture.status === "ended") return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!capture || capture.tabId !== tabId || capture.status === "ended") return;
  if (!tab) return endCapture("closed");
  if (siteOf(tab.url)?.host === capture.host) {
    if (capture.status === "away") capture.status = "on";
    if (reloaded) staleTokens(reloaded);
    showBadge();
    return saveCapture();
  }
  // With access to the site, wait for a sign-in page to send the tester back.
  const kept = await chrome.permissions.contains({ origins: [capture.pattern] }).catch(() => false);
  if (!kept) return endCapture("left");
  staleTokens();
  if (capture.status === "on") capture.status = "away";
  return saveCapture();
}

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status || change.url)
    checkTab(tabId, change.status === "loading" && !change.url && Date.now());
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  await captureReady;
  if (capture?.tabId === tabId && capture.status !== "ended") await endCapture("closed");
});
chrome.runtime.onStartup.addListener(async () => {
  await releaseHosts();
  await chrome.permissions.remove({ permissions: ["cookies"] }).catch(() => {});
});
// The listener covers a newly allowed host only after it is registered again.
chrome.permissions.onAdded.addListener(async (added) => {
  await captureReady;
  if (isActive()) arm();
  // Chrome's prompt can close the popup, so the worker finishes turning on automatic copy.
  if (capture?.auto && added?.permissions?.includes("clipboardWrite")) {
    capture.auto.on = true;
    showBadge();
    await saveCapture();
  }
});

async function describeCapture() {
  // Chrome leaves the keys empty when another extension already uses them.
  const commands = await chrome.commands.getAll().catch(() => []);
  const shortcut = {
    keys: commands.find(({ name }) => name === "copy-latest")?.shortcut ?? "",
    allowed: await shortcutAllowed(),
  };
  if (!capture) return { status: "off" };
  if (capture.status === "ended")
    return { status: "ended", reason: capture.reason, host: capture.host, tabId: capture.tabId };
  const { status, tabId, host, origin, limited, selected, recent, auto, renewal = null } = capture;
  const tokens = Object.values(capture.tokens);
  // Equal values share a group number, so a view can say "same token" without the value.
  const token = ({ id, api, ordinal, first, last, uses, value }) => {
    const group = Math.min(...tokens.filter((t) => t.value === value).map((t) => t.ordinal));
    return { id, api, ordinal, group, first, last, uses };
  };
  return {
    status,
    tabId,
    host,
    origin,
    limited,
    selected,
    format: capture.format ?? "raw",
    shortcut,
    auto: auto?.on
      ? { api: auto.api, result: auto.result, ordinal: auto.ordinal, time: auto.time }
      : null,
    renewal: renewal && { api: renewal.api, since: renewal.since, result: renewal.result },
    apis: capture.apis.map(({ call, ...api }) => api),
    // Metadata only. A view asks for each value it needs to show or copy.
    tokens: tokens.map(token),
    recent: [...recent],
  };
}

const captureActions = {
  "capture-state": () => {},
  "capture-pause": () => {
    if (!isActive()) return;
    capture.status = "paused";
    showBadge();
    disarm();
  },
  "capture-resume": () => {
    if (capture?.status !== "paused") return;
    capture.status = "on";
    capture.since = Date.now();
    staleTokens();
    arm();
    showBadge();
  },
  "capture-stop": () => endCapture(),
  "capture-raw": () => {
    if (capture?.apis) capture.format = "raw";
  },
  "capture-bearer": () => {
    if (capture?.apis) capture.format = "bearer";
  },
  "capture-auto-off": () => {
    if (!capture?.apis) return;
    capture.auto = null;
    showBadge();
  },
  // Automatic copy needs the same permission, so it ends too.
  "shortcut-off": async () => {
    captureActions["capture-auto-off"]();
    await chrome.permissions.remove({ permissions: ["clipboardWrite"] }).catch(() => {});
  },
  // Earlier versions only. The token each API uses now stays.
  "capture-forget": () => {
    if (!capture?.apis) return;
    capture.recent = capture.recent.filter((id) => capture.apis.some((api) => api.token === id));
    dropUnused();
  },
};
const captureTokenActions = {
  "capture-select": (id) => {
    if (capture?.apis?.some((api) => api.id === id)) capture.selected = id;
  },
  // One API at a time. It starts to copy only once Chrome allows changes to the clipboard.
  "capture-auto": async (id) => {
    if (!isActive() || !capture.apis.some((api) => api.id === id && api.token)) return;
    const auto = { api: id, on: false, result: "waiting", ordinal: 0, time: 0 };
    capture.auto = auto;
    if (await shortcutAllowed()) auto.on = true;
    showBadge();
  },
  "capture-renew": async (id) => {
    const api = capture?.status === "on" && capture.apis.find((item) => item.id === id);
    const value = api && capture.tokens[api.token]?.value;
    if (!value) return;
    const { documentId, tabId } = capture;
    capture.selected = id;
    capture.renewal = { api: id, value, documentId, since: Date.now(), result: "waiting" };
    staleTokens();
    await saveCapture();
    await chrome.tabs.reload(tabId).catch(() => {});
  },
  "capture-drop": (id) => {
    if (!capture?.apis || capture.apis.some((api) => api.token === id)) return;
    capture.recent = capture.recent.filter((entry) => entry !== id);
    dropUnused();
  },
};

async function handleCapture(message) {
  await captureReady;
  // A quiet page sends no request, so the hour is also checked before a view sees a token.
  if (capture?.viewed && Date.now() - capture.viewed > captureLimit.idle) await endCapture("idle");
  else if (capture?.viewed) capture.viewed = Date.now();
  if (typeof message === "string") await captureActions[message]();
  else if (message[0] === "capture-read") return capture?.tokens?.[message[1]]?.value ?? null;
  else if (message[0] === "capture-call")
    return capture?.apis?.find((api) => api.id === message[1])?.call ?? null;
  else if (message[0] === "capture-start") {
    if (!(await startCapture(message[1], message[2]))) return null;
  } else await captureTokenActions[message[0]](message[1]);
  if (message !== "capture-state") await saveCapture();
  return describeCapture();
}

// The keyboard shortcut and automatic copy. Both are off until the tester turns them on and
// Chrome allows changes to the clipboard.
const shortcutAllowed = () =>
  chrome.permissions.contains({ permissions: ["clipboardWrite"] }).catch(() => false);
const formatted = (value) => (capture.format === "bearer" ? `Bearer ${value}` : value);
// One copy at a time, in order. The value is read last, so an outdated one is never copied.
let copying = Promise.resolve();
function copyText(read) {
  copying = copying.then(() => writeClipboard(read));
  return copying;
}
async function writeClipboard(read) {
  try {
    if (!(await chrome.offscreen.hasDocument()))
      await chrome.offscreen.createDocument({
        url: "copy.html",
        reasons: ["CLIPBOARD"],
        justification: "Copy a token with the shortcut or the automatic copy the tester turned on.",
      });
    const text = read();
    return text ? (await chrome.runtime.sendMessage(["copy-text", text])) === true : null;
  } catch {
    return false;
  } finally {
    await chrome.offscreen.closeDocument().catch(() => {});
  }
}
// The same rules as the button: one clear choice, and a token sent since the last reload.
async function copyLatest() {
  await captureReady;
  let copied = false;
  if (capture?.status === "on" && Date.now() - capture.viewed <= captureLimit.idle) {
    const sent = capture.apis.filter((api) => api.token);
    const api =
      sent.find((item) => item.id === capture.selected) ?? (sent.length === 1 ? sent[0] : null);
    const value = api?.fresh && capture.tokens[api.token]?.value;
    if (value && (await shortcutAllowed())) copied = await copyText(() => formatted(value));
  }
  showCopied(copied);
  return copied;
}
// Runs only for a value that differs from the last one, so a reload never replaces the clipboard.
async function autoCopy(apiId, tokenId) {
  const current = () => {
    const auto = isActive() && capture.auto;
    if (!auto?.on || auto.api !== apiId) return null;
    const isLatest = capture.apis.some((api) => api.id === apiId && api.token === tokenId);
    return isLatest ? capture.tokens[tokenId] : null;
  };
  if (!current()) return;
  const copied = await copyText(() => {
    const token = current();
    return token && formatted(token.value);
  });
  const token = current();
  if (copied === null || !token) return;
  const result = copied ? "copied" : "failed";
  Object.assign(capture.auto, { result, ordinal: token.ordinal, time: Date.now() });
  showCopied(copied);
  await saveCapture();
}
function showCopied(copied) {
  const text = copied ? "✓" : "!";
  const tabId = capture?.tabId;
  chrome.action.setBadgeText({ text }).catch(() => {});
  if (tabId) chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  setTimeout(() => {
    chrome.action.setBadgeText({ text: "" }).catch(() => {});
    showBadge();
  }, 1500);
}
chrome.commands.onCommand.addListener((name) => {
  if (name === "copy-latest") copyLatest();
});

function captureRequest(message) {
  if (typeof message === "string") return Object.hasOwn(captureActions, message);
  if (!Array.isArray(message)) return false;
  const [action, id, documentId] = message;
  if (action === "capture-start")
    return (
      message.length === 3 &&
      Number.isSafeInteger(id) &&
      id > 0 &&
      typeof documentId === "string" &&
      /^[0-9a-f-]{32,36}$/i.test(documentId)
    );
  return (
    message.length === 2 &&
    typeof id === "string" &&
    /^[0-9a-f]{32}$/.test(id) &&
    (["capture-read", "capture-call"].includes(action) ||
      Object.hasOwn(captureTokenActions, action))
  );
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const views = ["popup.html", "popup.html#workspace"].map((path) => chrome.runtime.getURL(path));
  if (sender.id !== chrome.runtime.id || !views.includes(sender.url) || !captureRequest(message))
    return;
  handleCapture(message).then(reply, () => reply(null));
  return true;
});
