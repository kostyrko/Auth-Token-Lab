import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";

const id = "abcdefghijklmnopabcdefghijklmnop";
const origin = `chrome-extension://${id}/`;
const popup = { id, url: `${origin}popup.html` };
const workspace = { id, url: `${popup.url}#workspace`, frameId: 0, tab: { id: 8, windowId: 9 } };
const source = { tabId: 5, windowId: 2, documentId: "1234567812344123A123123456789ABC" };
const open = ["open-workspace", source.tabId, source.windowId, source.documentId];
const claim = "claim-workspace";

type MessageListener = (
  message: unknown,
  sender: unknown,
  reply: (value: unknown) => void,
) => boolean | undefined;

function worker() {
  vi.useFakeTimers();
  const importScripts = vi.fn();
  const getURL = vi.fn((path: string) => origin + path);
  const create = vi.fn();
  const createWindow = vi.fn().mockResolvedValue({ id: 9, tabs: [{ id: 8 }] });
  type Listener = (details: { reason: string }) => void;
  const addListener = vi.fn<(handler: Listener) => void>();
  const onMessage = { addListener: vi.fn<(handler: MessageListener) => void>() };
  const chrome = {
    runtime: { id, onInstalled: { addListener }, onMessage, getURL },
    tabs: { create },
    windows: { create: createWindow },
  };
  runInNewContext(readFileSync("public/install.js", "utf8"), {
    chrome,
    Date,
    setTimeout,
    clearTimeout,
    importScripts,
  });
  // Capture has its own tests. The launcher may load the two packaged files only.
  expect(importScripts.mock.calls).toEqual([["capture.js", "site-tokens.js"]]);
  function send(message: unknown, sender: unknown) {
    const handler = onMessage.addListener.mock.calls[0]?.[0];
    if (!handler) throw new Error("Missing message handler");
    return new Promise<unknown>((resolve) => {
      if (handler(message, sender, resolve) !== true) resolve(undefined);
    });
  }
  return { create, createWindow, getURL, addListener, send };
}

afterEach(() => {
  vi.useRealTimers();
});

it("opens only the bundled guide on install and stays quiet on updates and worker startup", () => {
  const { create, createWindow, getURL, addListener } = worker();
  expect(addListener).toHaveBeenCalledTimes(1);
  const listener = addListener.mock.calls[0]?.[0];
  if (!listener) throw new Error("Missing install handler");
  for (const reason of ["update", "chrome_update", "shared_module_update"]) listener({ reason });
  expect(create).not.toHaveBeenCalled();
  expect(getURL).not.toHaveBeenCalled();

  listener({ reason: "install" });
  expect(getURL.mock.calls).toEqual([["guide.html"]]);
  expect(create.mock.calls).toEqual([[{ url: `${origin}guide.html` }]]);
  expect(createWindow).not.toHaveBeenCalled();
});

it("hands only the source identity to the matching workspace once", async () => {
  const { send, createWindow } = worker();
  expect(await send(open, popup)).toBe(true);
  expect(createWindow.mock.calls).toEqual([
    [{ url: workspace.url, type: "popup", width: 540, height: 750 }],
  ]);
  for (const sender of [
    { ...workspace, id: "another-extension" },
    { ...workspace, url: popup.url },
    { ...workspace, frameId: 1 },
    { ...workspace, tab: { id: 7, windowId: 9 } },
    { ...workspace, tab: { id: 8, windowId: 7 } },
  ]) {
    expect(await send(claim, sender)).toBeFalsy();
  }
  expect(await send([claim, "extra"], workspace)).toBeFalsy();
  expect(await send(claim, workspace)).toEqual(source);
  expect(await send(claim, workspace)).toBeFalsy();
});

it("refuses malformed requests and senders outside the extension popup", async () => {
  const { send, createWindow } = worker();
  for (const message of [
    null,
    "open-workspace",
    ["open-workspace", 0, 2, source.documentId],
    ["open-workspace", 5, Number.MAX_SAFE_INTEGER + 1, source.documentId],
    ["open-workspace", 5, 2, "invalid"],
    [...open, "extra"],
  ]) {
    expect(await send(message, popup)).toBeFalsy();
  }
  expect(await send(open, workspace)).toBeFalsy();
  expect(await send(open, { ...popup, id: "another-extension" })).toBeFalsy();
  expect(createWindow).not.toHaveBeenCalled();
});

it("keeps overlapping opens separate even when a workspace claims immediately", async () => {
  const { send, createWindow } = worker();
  let finish!: (value: unknown) => void;
  createWindow.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const first = send(["open-workspace", 6, 3, source.documentId], popup);
  const second = send(open, popup);
  const early = send(claim, { ...workspace, tab: { id: 10, windowId: 11 } });
  expect(await second).toBe(true);
  expect(await send(claim, workspace)).toEqual(source);
  finish({ id: 11, tabs: [{ id: 10 }] });
  expect(await first).toBe(true);
  expect(await early).toEqual({ ...source, tabId: 6, windowId: 3 });
});

it("releases both sides of a stalled window creation", async () => {
  const { send, createWindow } = worker();
  createWindow.mockReturnValueOnce(new Promise(() => {}));
  const opening = send(open, popup);
  const waiting = send(claim, workspace);
  vi.advanceTimersByTime(10_001);
  expect(await opening).toBe(false);
  expect(await waiting).toBeFalsy();
});

it("reports a window creation failure without leaving a claimable source", async () => {
  const { send, createWindow } = worker();
  createWindow.mockRejectedValueOnce(new Error("Cannot open window"));
  expect(await send(open, popup)).toBe(false);
  expect(await send(claim, workspace)).toBeFalsy();
});

it("expires an unclaimed handoff after ten seconds", async () => {
  const { send } = worker();
  expect(await send(open, popup)).toBe(true);
  vi.advanceTimersByTime(10_001);
  expect(await send(claim, workspace)).toBeFalsy();
});
