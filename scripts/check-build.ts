import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import sourceManifest from "../public/manifest.json" with { type: "json" };
import { validatePackage } from "./validate-package.ts";

const labs = process.argv.includes("--labs");
const directory = labs ? "dist-labs" : "dist";
const manifest = JSON.parse(readFileSync(`${directory}/manifest.json`, "utf8"));
assert.deepEqual(manifest, sourceManifest, "The build changed the extension manifest");
validatePackage(directory, manifest);
const assets = `${directory}/assets`;
const script = readdirSync(assets)
  .filter((name) => name.endsWith(".js"))
  .map((name) => readFileSync(`${assets}/${name}`, "utf8"))
  .join("\n");
for (const label of [
  "Capture Before",
  "· Experimental",
  "Remove qa_session",
  "Review selection",
  "Playwright TypeScript",
]) {
  assert.equal(script.includes(label), labs, "Unexpected experimental feature set");
}
console.log("Verified the packaged manifest, popup, guide, install worker and icons.");
