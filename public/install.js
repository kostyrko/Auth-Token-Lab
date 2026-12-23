// Token capture and site storage are separate files so each can be reviewed on its own.
importScripts("capture.js", "site-tokens.js");

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("guide.html") });
});

// The toolbar can disappear before the new window loads. Keep only the source
// IDs in memory until that specific extension window claims them once.
const pending = new Set();
const validId = (id) => Number.isSafeInteger(id) && id > 0;
const documentIdPattern = /^(?:[0-9a-f]{32}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i;
const workspace = "popup.html#workspace";

async function claim(tab) {
  // The new document can be ready before windows.create resolves. Wait only
  // for its own window, even if another launch is still in progress.
  const attempts = [...pending].map(async (entry) => {
    const created = await entry.ready;
    if (created?.id !== tab.windowId || created.tabs?.[0]?.id !== tab.id || !pending.delete(entry))
      throw new Error("Unmatched window");
    return entry.source;
  });
  return Promise.any(attempts).catch(() => null);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  if (
    message === "claim-workspace" &&
    sender.url === chrome.runtime.getURL(workspace) &&
    sender.frameId === 0 &&
    validId(sender.tab?.id) &&
    validId(sender.tab?.windowId)
  ) {
    claim(sender.tab).then(reply);
    return true;
  }
  if (
    sender.url !== chrome.runtime.getURL("popup.html") ||
    !Array.isArray(message) ||
    message.length !== 4 ||
    message[0] !== "open-workspace"
  )
    return;
  const [, tabId, windowId, documentId] = message;
  if (
    !validId(tabId) ||
    !validId(windowId) ||
    typeof documentId !== "string" ||
    !documentIdPattern.test(documentId)
  )
    return;
  const entry = { source: { tabId, windowId, documentId } };
  pending.add(entry);
  const expiry = new Promise((resolve) => {
    setTimeout(() => {
      pending.delete(entry);
      resolve(null);
    }, 10000);
  });
  const opening = chrome.windows.create({
    url: chrome.runtime.getURL(workspace),
    type: "popup",
    width: 540,
    height: 750,
  });
  entry.ready = Promise.race([opening, expiry]).catch(() => null);
  entry.ready.then((created) => {
    const valid = validId(created?.id) && validId(created?.tabs?.[0]?.id);
    if (!valid) pending.delete(entry);
    reply(valid);
  });
  return true;
});
