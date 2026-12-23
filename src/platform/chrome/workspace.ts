import type { Target } from "./gate";

// Only browser-issued identifiers cross the boundary. The new window
// independently checks the document and reads its current API metadata.
export async function openWorkspace(source: Target): Promise<boolean> {
  try {
    return (
      (await chrome.runtime.sendMessage([
        "open-workspace",
        source.tabId,
        source.windowId,
        source.documentId,
      ])) === true
    );
  } catch {
    return false;
  }
}

export async function claimWorkspace(): Promise<Target | undefined> {
  try {
    const target: Target | null = await chrome.runtime.sendMessage("claim-workspace");
    if (!target) return;
    const { tabId, windowId, documentId } = target;
    if (
      Number.isSafeInteger(tabId) &&
      tabId > 0 &&
      Number.isSafeInteger(windowId) &&
      windowId > 0 &&
      typeof documentId === "string" &&
      documentId
    )
      return { tabId, windowId, documentId };
  } catch {
    // A standalone preview or an unavailable worker has no source tab.
  }
  return undefined;
}
