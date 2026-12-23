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
const guide = read("public/guide.html");
const screenshots = [
  "01-latest.png",
  "02-compare.png",
  "03-storage.png",
  "04-site-check.png",
  "05-expiry.png",
];
const sharedFiles = ["guide.css", metadata.icons["32"], metadata.icons["128"]];
const siteAssets = [...sharedFiles, "pages.css", ...screenshots.map((name) => `screens/${name}`)];

// Refresh stable asset URLs on release without changing the offline package.
function writePage(name: string, html: string) {
  for (const path of siteAssets) {
    html = html.replaceAll(`"./${path}"`, `"./${path}?v=${version}"`);
  }
  writeFileSync(join(output, name), html);
}

// Keep the interactive demo's instructions identical to the packaged tutorials.
function demoTutorials(html: string) {
  for (const id of ["sample", "apis"]) {
    const marker = `<!-- tutorial-${id} -->`;
    assert.equal(html.split(marker).length, 2, `Expected one demo marker: ${marker}`);
    const section = guide.split(`<section id="${id}">`)[1]?.split("</section>")[0];
    const heading = section?.match(/<h2>(.*?)<\/h2>/)?.[1];
    const steps = section?.match(/<ol class="steps">([\s\S]*?)<\/ol>/)?.[1];
    assert(heading && steps, `Missing tutorial heading or steps: ${id}`);
    html = html.replace(marker, () => `<h1>${heading}</h1>\n        <ol>${steps}</ol>`);
  }
  return html;
}

// Derive the public edition from the packaged guide. Fail if an insertion point drifts.
function publicGuide() {
  let html = guide;
  function replace(anchor: string, value: string) {
    assert.equal(html.split(anchor).length, 2, `Expected one guide anchor: ${anchor}`);
    html = html.replace(anchor, () => value);
  }
  replace(
    "</head>",
    `  <meta name="description" content="See the token your app sends to each API while you test a QA site. Check expiry, renewal and permission changes with Auth Token Lab for Chrome.">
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
      <a href="./privacy.html">Privacy policy</a>
    </nav>`,
  );
  for (const example of ["example", "demo"]) {
    replace(`./popup.html#${example}`, `./demo.html#${example}`);
  }
  replace("Try the tutorials", "Try without installing");
  replace(
    "<!-- online-scope -->",
    '<p><strong>In the online demo</strong> you can try <a href="#sample">JWT expiry</a> and <a href="#apis">Shared tokens</a> with built-in examples. <a href="#download">Install the extension</a> for all three tasks above.</p>',
  );
  const downloads = read("site/downloads.html").replaceAll("{{version}}", version);
  const changes = read("site/changelog.html");
  assert.equal(
    changes.match(/<dt>([^<]+)<\/dt>/)?.[1],
    version,
    "Update the changelog for this version",
  );
  replace("<footer>", `${downloads}\n${changes}\n      <footer>`);
  replace(
    "Auth Token Lab · Offline guide",
    `Auth Token Lab · v${version} · <a href="./privacy.html">Privacy policy</a>`,
  );
  assert(!html.includes("./popup.html") && !html.includes("{{version}}"));
  return html;
}

// The extension privacy checks run before this script. Only the archive contains
// extension code. Pages itself receives the independent sample-only demo.
function zipExtension(folder: string) {
  const name = `auth-token-lab-${version}.zip`;
  const archive = join(output, "downloads", name);
  const entries = [
    "manifest.json",
    "popup.html",
    "install.js",
    "capture.js",
    "site-tokens.js",
    "copy.html",
    "copy.js",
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

await build({
  mode: "pages",
  build: { outDir: output, emptyOutDir: true },
  plugins: [
    { name: "guide-tutorials", transformIndexHtml: { order: "pre", handler: demoTutorials } },
  ],
});
for (const folder of ["icons", "downloads", "screens"]) mkdirSync(join(output, folder));
for (const path of sharedFiles) copyFileSync(join("public", path), join(output, path));
copyFileSync("site/pages.css", join(output, "pages.css"));
writePage("privacy.html", read("site/privacy.html"));
writePage("demo.html", read(join(output, "demo.html")));
writePage("index.html", publicGuide());
const archive = zipExtension("dist");
await captureScreens(join(output, "screens"));

// Reject source maps, logs, copied extension files or other accidental publication.
const allowed = new Set(["index.html", "privacy.html", "demo.html", ...siteAssets, archive]);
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
console.log(`Built Auth Token Lab ${version} in _site/ with the verified package.`);
