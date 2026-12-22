import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sourceManifest from "../public/manifest.json" with { type: "json" };
import { validatePackage } from "./validate-package.ts";

const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8"));
assert.deepEqual(manifest, sourceManifest, "The build changed the extension manifest");
validatePackage("dist", manifest);
console.log("Verified the packaged manifest, popup and icons.");
