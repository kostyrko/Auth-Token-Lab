import { hostPattern } from "./capture";
import type { Target } from "./gate";

/** Entries in "indexeddb" can be read, never changed. */
export type SiteStore = "local" | "session" | "cookie" | "indexeddb";
export type SiteEntry = {
  id: string;
  store: SiteStore;
  key: string;
  /** Where the token sits inside JSON. Empty when the whole entry is the token. */
  path: string[];
  present: boolean;
  /** IDs of captured APIs that were last sent this same value. */
  apis: string[];
  cookie?: {
    domain: string;
    path: string;
    httpOnly: boolean;
    secure: boolean;
    expires: number | null;
    /** Kept apart for each site that embeds this one. */
    partitioned: boolean;
  };
};
export type SiteChange = {
  id: string;
  store: SiteStore;
  key: string;
  kind: "added" | "removed" | "replaced";
};
export type SiteResult = "done" | "located" | "changed" | "away" | "failed" | "full";
export type SiteState =
  | { status: "off" }
  | { status: "closed"; host: string }
  | {
      status: "on";
      tabId: number;
      host: string;
      origin: string;
      /** Chrome lets the extension read this site's cookies. */
      cookies: boolean;
      limited: boolean;
      result?: SiteResult;
      entries: SiteEntry[];
      changes: SiteChange[];
    };
export type OpenSite = Extract<SiteState, { status: "on" }>;

// The worker does the work in public/site-tokens.js. Each message is a literal, so the
// package audit can check it. Only site-write carries a token, and only to that worker.
type Reply = Promise<SiteState | null | undefined>;
async function reply(request: () => Reply) {
  try {
    return (await request()) ?? undefined;
  } catch {
    return undefined;
  }
}
export const siteState = () => reply(async () => chrome.runtime.sendMessage("site-state"));
export const refindTokens = () => reply(async () => chrome.runtime.sendMessage("site-refind"));
export const reloadSite = () => reply(async () => chrome.runtime.sendMessage("site-reload"));
export const clearSite = () => reply(async () => chrome.runtime.sendMessage("site-clear"));
export const findTokens = (target: Target) =>
  reply(async () => chrome.runtime.sendMessage(["site-find", target.tabId, target.documentId]));
export const locateEntry = (entry: { store: SiteStore; key: string }) =>
  reply(async () => chrome.runtime.sendMessage(["site-locate", entry.store, entry.key]));
export const writeEntry = (entry: { id: string; value: string }) =>
  reply(async () => chrome.runtime.sendMessage(["site-write", entry.id, entry.value]));
export const removeEntry = (entry: { id: string }) =>
  reply(async () => chrome.runtime.sendMessage(["site-remove", entry.id]));
export const undoChange = (change: { id: string }) =>
  reply(async () => chrome.runtime.sendMessage(["site-undo", change.id]));

/** Always reads the page again, so the value is never older than this call. */
export async function readEntry(entry: { id: string }): Promise<string | undefined> {
  try {
    const value: unknown = await chrome.runtime.sendMessage(["site-read", entry.id]);
    return typeof value === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Chrome asks the tester once and names the site. Call this directly from a click. */
export async function allowCookies(origin: string): Promise<boolean> {
  try {
    return await chrome.permissions.request({
      permissions: ["cookies"],
      origins: [hostPattern(origin)],
    });
  } catch {
    return false;
  }
}
