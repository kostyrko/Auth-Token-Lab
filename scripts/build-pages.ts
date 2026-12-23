import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "vite";
import metadata from "../public/manifest.json" with { type: "json" };
import { captureScreens } from "./pages-captures.ts";

const output = resolve("_site");
const { version } = metadata;
assert.match(version, /^\d+\.\d+\.\d+$/);
const read = (file: string) => readFileSync(file, "utf8").replaceAll("\r\n", "\n");

// Derive the public edition from the packaged guide. Fail if an insertion point drifts.
function publicGuide() {
  let html = read("public/guide.html");
  function replace(anchor: string, value: string) {
    assert.equal(html.split(anchor).length, 2, `Expected one guide anchor: ${anchor}`);
    html = html.replace(anchor, () => value);
  }
  replace(
    "</head>",
    `  <meta name="description" content="Check sample JWT permissions, expiry and shared sessions with Auth Token Lab. Try the interactive demo or download the Chrome extension.">
  <link rel="stylesheet" href="./pages.css">
</head>`,
  );
  replace(
    '<span class="offline">Works offline</span>',
    `<a class="project" href="https://github.com/kostyrko/Auth-Token-Lab">GitHub ↗</a>
      <a class="button" href="#download">Download <span>v${version} ↓</span></a>`,
  );
  replace(
    "<!-- online-links -->",
    `<a href="#download">Download &amp; install</a>
      <a href="#screenshots">Screenshots</a>`,
  );
  replace(
    "</nav>",
    `  <a href="#changelog">Changelog</a>
    </nav>`,
  );
  for (const example of ["example", "demo"]) {
    replace(`./popup.html#${example}`, `./demo.html#${example}`);
  }
  replace("Quick start · 2 minutes", "Interactive demo · 2 minutes");
  replace("Try a sample token", "Try without installing");
  replace(
    "<!-- online-scope -->",
    '<p><strong>In the online demo</strong> you can use built-in examples, the simulator, sample storage and history. <a href="#download">Install the extension</a> to check your own test samples, find APIs on a page, copy tokens or export simulations.</p>',
  );
  const downloads = read("site/downloads.html").replaceAll("{{version}}", version);
  replace('<section id="tab">', `${downloads}\n      <section id="tab">`);
  const changes = read("site/changelog.html");
  assert.equal(
    changes.match(/<dt>([^<]+)<\/dt>/)?.[1],
    version,
    "Update the changelog for this version",
  );
  replace("<footer>", `${changes}\n      <footer>`);
  replace("Auth Token Lab · Offline guide", `Auth Token Lab · v${version}`);
  assert(!html.includes("./popup.html") && !html.includes("{{version}}"));
  return html;
}

// The extension privacy checks run before this script. Only the two archives contain
// extension code. Pages itself receives the independent sample-only demo.
function zipExtension(folder: string, variant: string) {
  const name = `auth-token-lab-${version}-${variant}.zip`;
  const archive = join(output, "downloads", name);
  const entries = [
    "manifest.json",
    "popup.html",
    "install.js",
    "guide.html",
    "guide.css",
    ...Object.values(metadata.icons),
    ...readdirSync(join(folder, "assets")).map((file) => `assets/${file}`),
  ].sort();
  execFileSync("zip", ["-q", "-X", "-9", archive, ...entries], { cwd: folder });
  execFileSync("unzip", ["-tq", archive]);
  assert.deepEqual(
    execFileSync("unzip", ["-Z1", archive], { encoding: "utf8" }).trim().split("\n").sort(),
    entries,
  );
  return `downloads/${name}`;
}

await build({ mode: "pages", build: { outDir: output, emptyOutDir: true } });
for (const folder of ["icons", "downloads", "screens"]) mkdirSync(join(output, folder));
for (const path of ["guide.css", "icons/lab-32.png", "icons/lab-128.png"])
  copyFileSync(join("public", path), join(output, path));
copyFileSync("site/pages.css", join(output, "pages.css"));
writeFileSync(join(output, "index.html"), publicGuide());
const packages = [zipExtension("dist", "mvp"), zipExtension("dist-labs", "labs")];
await captureScreens(join(output, "screens"));

// Reject source maps, logs, copied extension files or other accidental publication.
const allowed = new Set([
  "index.html",
  "guide.css",
  "pages.css",
  "demo.html",
  "icons/lab-32.png",
  "icons/lab-128.png",
  "screens/jwt.png",
  "screens/sessions.png",
  "screens/expiry.png",
  ...packages,
]);
const files = readdirSync(output, { recursive: true, withFileTypes: true });
for (const file of files) {
  if (file.isDirectory()) continue;
  const path = join(file.parentPath, file.name).slice(output.length + 1);
  assert(
    file.isFile() && (allowed.delete(path) || /^assets\/[\w-]+\.(js|css)$/.test(path)),
    `Unexpected public file: ${path}`,
  );
}
assert.equal(allowed.size, 0, "Incomplete Pages output");
console.log(`Built Auth Token Lab ${version} in _site/ with both verified packages.`);
