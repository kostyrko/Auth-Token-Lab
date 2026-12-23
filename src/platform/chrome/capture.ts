import type { Call } from "../../domain/curl";
import type { Target } from "./gate";

export type CapturedApi = {
  id: string;
  ordinal: number;
  origin: string;
  host: string;
  rule: "Web" | "Management" | "Reports" | "Candidate";
  version: string;
  /** A short word from the path. Empty when the path could identify an account. */
  path: string;
  count: number;
  last: number;
  token: string | null;
  /** False after a reload, Resume or a sign-in page, until the API is called again. */
  fresh: boolean;
  changes: number;
  /** The API received an Authorization header that is not Bearer. Its value is never kept. */
  other: boolean;
};
export type CapturedToken = {
  id: string;
  api: string;
  ordinal: number;
  /** Equal for tokens with the same value. */
  group: number;
  first: number;
  last: number;
  uses: number;
};
export type EndReason = "closed" | "left" | "idle";
export type CaptureState =
  | { status: "off" }
  | { status: "ended"; reason: EndReason; host: string; tabId: number }
  | {
      status: "on" | "paused" | "away";
      tabId: number;
      host: string;
      origin: string;
      limited: boolean;
      selected: string | null;
      /** What the keyboard shortcut and automatic copy use. */
      format: "raw" | "bearer";
      shortcut: { keys: string; allowed: boolean };
      /** Copies each new token of one API. Null until the tester turns it on and Chrome agrees. */
      auto: {
        api: string;
        result: "waiting" | "copied" | "failed";
        ordinal: number;
        time: number;
      } | null;
      /** The answer to "Get a new token". Kept in the worker, because the page reloads. */
      renewal: { api: string; since: number; result: "waiting" | "new" | "same" } | null;
      apis: CapturedApi[];
      tokens: CapturedToken[];
      recent: string[];
    };
export type ActiveCapture = Extract<CaptureState, { apis: CapturedApi[] }>;

export function isActive(state: CaptureState | undefined): state is ActiveCapture {
  return !!state && "apis" in state;
}

// The worker accepts only these messages. Each is a literal so the package audit can check it.
type Reply = Promise<CaptureState | null | undefined>;
async function reply(request: () => Reply) {
  try {
    return (await request()) ?? undefined;
  } catch {
    // A standalone preview has no worker.
    return undefined;
  }
}

export const captureState = () => reply(async () => chrome.runtime.sendMessage("capture-state"));
export const pauseCapture = () => reply(async () => chrome.runtime.sendMessage("capture-pause"));
export const resumeCapture = () => reply(async () => chrome.runtime.sendMessage("capture-resume"));
export const stopCapture = () => reply(async () => chrome.runtime.sendMessage("capture-stop"));
export const forgetPrevious = () => reply(async () => chrome.runtime.sendMessage("capture-forget"));
export const startCapture = (target: Target) =>
  reply(async () => chrome.runtime.sendMessage(["capture-start", target.tabId, target.documentId]));
export const selectCaptured = (api: { id: string }) =>
  reply(async () => chrome.runtime.sendMessage(["capture-select", api.id]));
export const dropCaptured = (token: { id: string }) =>
  reply(async () => chrome.runtime.sendMessage(["capture-drop", token.id]));

/** Reload the QA page and watch what the app sends to this API next. */
export const renewCaptured = (api: { id: string }) =>
  reply(async () => chrome.runtime.sendMessage(["capture-renew", api.id]));
export const copyRaw = () => reply(async () => chrome.runtime.sendMessage("capture-raw"));
export const copyBearer = () => reply(async () => chrome.runtime.sendMessage("capture-bearer"));
/** Safe to repeat. The worker waits for Chrome's permission before it copies anything. */
export const autoCopyOn = (api: { id: string }) =>
  reply(async () => chrome.runtime.sendMessage(["capture-auto", api.id]));
export const autoCopyOff = () => reply(async () => chrome.runtime.sendMessage("capture-auto-off"));
export const shortcutOff = () => reply(async () => chrome.runtime.sendMessage("shortcut-off"));
/** Chrome asks the tester. Call this directly from a click. */
export async function allowShortcut(): Promise<boolean> {
  try {
    return await chrome.permissions.request({ permissions: ["clipboardWrite"] });
  } catch {
    return false;
  }
}

/** The last request to this API, without its query. */
export async function capturedCall(api: { id: string }): Promise<Call | undefined> {
  try {
    const call: unknown = await chrome.runtime.sendMessage(["capture-call", api.id]);
    if (!call || typeof call !== "object" || !("method" in call) || !("path" in call)) return;
    const { method, path } = call;
    return typeof method === "string" && typeof path === "string" ? { method, path } : undefined;
  } catch {
    return undefined;
  }
}

export async function readCaptured(token: { id: string }): Promise<string | undefined> {
  try {
    const value: unknown = await chrome.runtime.sendMessage(["capture-read", token.id]);
    return typeof value === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}

// Chrome shows its own prompt that names these sites. Call this directly from a click.
export async function requestHosts(origins: string[]): Promise<boolean> {
  try {
    return await chrome.permissions.request({ origins: origins.map(hostPattern) });
  } catch {
    return false;
  }
}

export async function missingHosts(origins: string[]): Promise<string[]> {
  const missing: string[] = [];
  for (const origin of new Set(origins)) {
    const allowed = await chrome.permissions
      .contains({ origins: [hostPattern(origin)] })
      .catch(() => false);
    if (!allowed) missing.push(origin);
  }
  return missing;
}

export function hostPattern(origin: string) {
  const { protocol, hostname } = new URL(origin);
  return `${protocol}//${hostname}/*`;
}
