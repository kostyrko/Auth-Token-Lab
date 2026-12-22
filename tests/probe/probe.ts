import { isReading, readResources } from "../../src/platform/chrome/read.ts";

const session = crypto.randomUUID();
const opened = performance.timeOrigin;
let attempt = 0;
let identity = "";
const output = document.querySelector("output") ?? document.createElement("output");
const refresh = document.querySelector("button") ?? document.createElement("button");
const results = document.querySelector("pre") ?? document.createElement("pre");
const target = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url?.match(/^https?:\/\//)) throw new Error();
  const [{ documentId } = {}] = await chrome.scripting.executeScript({
    target: { tabId: tab.id, frameIds: [0] },
    world: "ISOLATED",
    func: () => true,
  });
  if (!documentId) throw new Error();
  return { tabId: tab.id, documentId };
};
async function probe() {
  refresh.disabled = true;
  const index = ++attempt;
  try {
    const before = await target();
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: before.tabId, documentIds: [before.documentId] },
      world: "ISOLATED",
      func: readResources,
      args: [{ session, opened, attempt: index }],
    });
    const after = await target();
    if (
      JSON.stringify(before) !== JSON.stringify(after) ||
      frame?.frameId !== 0 ||
      frame.documentId !== before.documentId ||
      !isReading(frame.result)
    )
      throw new Error();
    const snapshot = JSON.stringify(frame.result);
    if (/MARKER|http:|https:|127\.0\.0\.1|\/api\//.test(snapshot)) throw new Error();
    const result = frame.result;
    const ids = result.groups.map((group) => group.id);
    const stable = identity === "" || ids.join() === identity;
    identity = ids.join();
    if (!stable || new Set(ids).size !== ids.length) throw new Error();
    output.textContent = `${result.groups.length} groups${result.partial ? " partial" : ""} · read ${index}`;
    results.textContent = result.groups
      .map((g) => `${g.rule} ${g.version} #${g.ordinal} ×${g.count}`)
      .join("\n");
  } catch {
    output.textContent = "Unavailable";
    results.textContent = "";
  } finally {
    refresh.disabled = false;
  }
}
refresh.onclick = probe;
void probe();
