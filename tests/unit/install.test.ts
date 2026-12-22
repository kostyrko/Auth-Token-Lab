import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

it("opens only the bundled guide on install and stays quiet on updates and worker startup", () => {
  const origin = "chrome-extension://abcdefghijklmnopabcdefghijklmnop/";
  const getURL = vi.fn((path: string) => origin + path);
  const create = vi.fn();
  type Listener = (details: { reason: string }) => void;
  const addListener = vi.fn<(handler: Listener) => void>();
  const chrome = { runtime: { onInstalled: { addListener }, getURL }, tabs: { create } };
  runInNewContext(readFileSync("public/install.js", "utf8"), { chrome });

  expect(addListener).toHaveBeenCalledTimes(1);
  const listener = addListener.mock.calls[0]?.[0];
  if (!listener) throw new Error("Missing install handler");
  for (const reason of ["update", "chrome_update", "shared_module_update"]) listener({ reason });
  expect(create).not.toHaveBeenCalled();
  expect(getURL).not.toHaveBeenCalled();

  listener({ reason: "install" });
  expect(getURL.mock.calls).toEqual([["guide.html"]]);
  expect(create.mock.calls).toEqual([[{ url: `${origin}guide.html` }]]);
});
