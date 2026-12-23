import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { resolve } from "node:path";
import type manifest from "../public/manifest.json";

export function validatePackage(directory: string, metadata: typeof manifest) {
  function requireFile(path: string) {
    assert.match(path, /^[\w.-]+(?:\/[\w.-]+)*$/, "Only package-relative paths are allowed");
    assert(!path.split("/").includes(".."), "Path leaves the extension directory");
    const file = statSync(resolve(directory, path), { throwIfNoEntry: false });
    assert(file?.isFile() && file.size > 0, `Missing or empty extension file: ${path}`);
  }

  assert(
    typeof metadata.description === "string" &&
      metadata.description.trim().length > 0 &&
      metadata.description.length <= 132,
    "Chrome Web Store descriptions must contain 1 to 132 characters",
  );
  requireFile(metadata.action.default_popup);
  requireFile(metadata.background.service_worker);
  for (const file of ["capture.js", "site-tokens.js", "copy.html", "copy.js"]) requireFile(file);
  requireFile("guide.html");
  requireFile("guide.css");
  for (const icon of Object.values(metadata.icons)) requireFile(icon);
  for (const icon of Object.values(metadata.action.default_icon)) requireFile(icon);
}
