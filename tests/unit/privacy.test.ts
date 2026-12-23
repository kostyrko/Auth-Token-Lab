import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build, minifySync, parseSync } from "vite";
import { describe, expect, it } from "vitest";
import manifest from "../../public/manifest.json";
import { auditPrivacy, canaries, countMarkers, workerHashes } from "../../scripts/privacy";

const config = { use: { trace: "off", screenshot: "off", video: "off" } };
const sample = manifest;
const js = "dist/assets/popup-a.js";
const css = "dist/assets/popup-b.css";
const html = "dist/popup.html";
const popup = `<!doctype html>
<link rel="icon" href="./icons/lab-32.png">
<script type="module" crossorigin src="./assets/popup-a.js"></script>
<link rel="stylesheet" crossorigin href="./assets/popup-b.css">`;

function fixture(root: string) {
  const file = (name: string) => join(root, name);
  for (const name of ["package.json", "package-lock.json"]) copyFileSync(name, file(name));
  for (const folder of ["dist", "public"]) {
    cpSync("public/icons", file(`${folder}/icons`), { recursive: true });
    for (const name of ["guide.html", "guide.css", ...Object.keys(workerHashes)])
      copyFileSync(`public/${name}`, file(`${folder}/${name}`));
  }
  mkdirSync(file("dist/assets"));
  const writeManifest = (value: unknown) => {
    for (const folder of ["dist", "public"])
      writeFileSync(file(`${folder}/manifest.json`), JSON.stringify(value));
  };
  writeManifest(sample);
  writeFileSync(
    file(js),
    `const demo=["TEST_A","TEST_B","fetch","xmlhttprequest"];
    chrome.tabs.query({active:true}); chrome.scripting.executeScript({});
    navigator.clipboard.writeText(demo[0]);`,
  );
  writeFileSync(file(css), "body{font-family:system-ui}");
  writeFileSync(file(html), popup);
  return { file, writeManifest, scan: () => auditPrivacy(root, config) };
}

function runCli(root: string) {
  return spawnSync(process.execPath, [resolve("scripts/check-privacy.ts")], {
    cwd: root,
    encoding: "utf8",
  });
}

describe("QA-01 and QA-35 static controls", () => {
  it("allows explicit Demo data, the offline guide and the fixed install listener", () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { scan } = fixture(temp.path);
    expect(scan().findings).toEqual({});
    expect(runCli(temp.path).status).toBe(0);
  });

  it("rejects broader privileges or a weaker CSP even if source and package agree", () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { scan, writeManifest } = fixture(temp.path);
    for (const delta of [
      { permissions: [] },
      { permissions: ["activeTab", "scripting"] },
      ...["cookies", "webRequestBlocking", "tabs", "clipboardRead", "clipboardWrite"].map((p) => ({
        permissions: [...sample.permissions, p],
      })),
      { host_permissions: ["<all_urls>"] },
      { host_permissions: ["https://*/*"] },
      { optional_host_permissions: ["<all_urls>"] },
      { optional_permissions: [...sample.optional_permissions, "history"] },
      { commands: {} },
      { content_scripts: [] },
      { background: { service_worker: "worker.js" } },
      {
        content_security_policy: {
          extension_pages: manifest.content_security_policy.extension_pages.replace(
            "connect-src 'none'",
            "connect-src *",
          ),
        },
      },
    ]) {
      writeManifest({ ...sample, ...delta });
      expect(scan().findings).toEqual({ manifest: 1 });
    }
    writeManifest(sample);
    expect(scan().ok).toBe(true);
  });

  it("rejects unexpected outputs, symlinks, source maps and modified icons", () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { file, scan } = fixture(temp.path);
    writeFileSync(file("dist/assets/popup-a.js.map"), "{}");
    expect(scan().findings).toEqual({ files: 1 });
    renameSync(file("dist/assets/popup-a.js.map"), file("dist/trace.txt"));
    expect(scan().findings).toEqual({ files: 1 });
    renameSync(file("dist/trace.txt"), file("removed.txt"));
    renameSync(file(js), file("source.js"));
    symlinkSync(file("source.js"), file(js));
    expect(scan().findings).toEqual({ script: 1 });
    appendFileSync(file("dist/icons/lab-16.png"), "x");
    expect(scan().findings).toEqual({ files: 1 });
  });

  it("blocks inline scripts, event handlers and unreviewed markup or styles", () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { file, scan } = fixture(temp.path);
    for (const tag of [
      "<script>void 0</script>",
      "<button onclick='x()'>",
      '<img src="//example.test/x">',
      '<meta http-equiv="refresh">',
      '<style>@import "x"</style>',
      "<iframe></iframe>",
    ]) {
      writeFileSync(file(html), popup + tag);
      expect(scan().findings).toEqual({ markup: 1 });
    }
    writeFileSync(file(html), popup.replace("popup-a.js", "missing.js"));
    expect(scan().findings).toEqual({ markup: 1 });
    writeFileSync(file(html), popup);
    for (const text of ['@import "x";', "body{background:url(x)}"]) {
      writeFileSync(file(css), text);
      expect(scan().findings).toEqual({ styles: 1 });
    }
  });

  it("rejects extra worker behavior and remote or executable content in the offline guide", () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { file, scan } = fixture(temp.path);
    for (const [asset, extra, problem] of [
      ["capture.js", "chrome.webRequest.onBeforeRequest.addListener(() => {});", "script"],
      ["site-tokens.js", "chrome.cookies.getAll({});", "script"],
      ["copy.js", "document.execCommand('paste');", "script"],
      ["copy.html", '<script src="other.js"></script>', "script"],
      ["install.js", "chrome.runtime.onStartup.addListener(() => {});", "script"],
      ["guide.css", '@import "other.css"', "styles"],
      ["guide.html", '<script src="install.js"></script>', "markup"],
      ["guide.html", '<a href="https://example.test/">Other</a>', "markup"],
      ["guide.html", '<a href="./popup.html#other">Other</a>', "markup"],
      ["guide.html", '<input type="text">', "markup"],
    ] as const) {
      const original = readFileSync(`public/${asset}`, "utf8");
      for (const folder of ["dist", "public"])
        writeFileSync(file(`${folder}/${asset}`), original + extra);
      expect(scan().findings).toEqual({ [problem]: 1 });
      for (const folder of ["dist", "public"]) writeFileSync(file(`${folder}/${asset}`), original);
    }
  });

  it("allows only literal workspace and guide URLs with fixed window options and no opener", () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { file, scan } = fixture(temp.path);
    const flags = "popup,noopener,noreferrer,width=540,height=750";
    const args = `'popup.html#workspace','_blank','${flags}'`;
    for (const syntax of [
      args,
      args.replaceAll("'", "`"),
      "'guide.html','_blank','noopener,noreferrer'",
    ]) {
      writeFileSync(file(js), `window.open(${syntax})`);
      expect(scan().ok).toBe(true);
    }
    for (const code of [
      `window.open(${args.replace("popup.html", "other.html")})`,
      `window.open(${args.replace("noopener,", "")})`,
      `window.open(${args}, data)`,
      `window.open(url,'_blank','${flags}')`,
      `window.open(\`popup.html#\${data}\`,'_blank','${flags}')`,
      `window.open('https://example.test','_blank','${flags}')`,
      "const external = window.open",
      "window.open('guide.html?value='+data,'_blank','noopener,noreferrer')",
      "window.open('guide.html','_blank','noopener')",
      "chrome.tabs.create({url:'guide.html'})",
    ]) {
      writeFileSync(file(js), code);
      expect(scan().findings).toEqual({ script: 1 });
    }
  });

  it("permits only the internal messages with the expected fields", () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { file, scan } = fixture(temp.path);
    const open = "['open-workspace',e.tabId,e.windowId,e.documentId]";
    const claim = "'claim-workspace'";
    const capture = [
      ...["state", "pause", "resume", "stop", "forget"].map((name) => `"capture-${name}"`),
      "['capture-start',t.tabId,t.documentId]",
      "['capture-read',t.id]",
      "['capture-select',t.id]",
      "['capture-drop',t.id]",
      "['capture-call',t.id]",
      "['capture-renew',t.id]",
      "['capture-auto',t.id]",
      "'capture-auto-off'",
      ...["state", "refind", "reload", "clear"].map((name) => `"site-${name}"`),
      "['site-find',t.tabId,t.documentId]",
      "['site-locate',e.store,e.key]",
      "['site-read',e.id]",
      "['site-write',e.id,e.value]",
    ];
    for (const arg of [
      ...capture,
      open,
      claim,
      open.replaceAll("'", "`"),
      claim.replaceAll("'", "`"),
    ]) {
      writeFileSync(file(js), `chrome.runtime.sendMessage(${arg})`);
      expect(scan().ok).toBe(true);
    }
    for (const arg of [
      "'other'",
      "'capture-all'",
      "['capture-read',t.value]",
      "['capture-renew',t.value]",
      "['capture-auto',t.value]",
      "['site-write',e.value,e.id]",
      "['site-write',e.id,other.value]",
      "['site-write',e.id,raw]",
      "['site-read',e.id,e.value]",
      "['capture-read',t.id,t.value]",
      "['capture-start',t.tabId]",
      "['capture-start',t.tabId,u.documentId]",
      "['capture-select',name]",
      `'recipient',${claim}`,
      `${claim},{}`,
      "payload",
      open.replace("e.tabId", "e.url"),
      open.replace("e.windowId", "other.windowId"),
      open.replace("e.windowId", "e['windowId']"),
      open.replace("e.documentId", "e.documentId,e.value"),
      open.replace("'open-workspace'", `\`open-\${name}\``),
    ]) {
      writeFileSync(file(js), `chrome.runtime.sendMessage(${arg})`);
      expect(scan().findings).toEqual({ script: 1 });
    }
  });

  it("permits only the reviewed missing-entry check in its isolated caller", async () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { file, scan } = fixture(temp.path);
    const output = await build({
      configFile: false,
      logLevel: "silent",
      build: {
        target: "chrome106",
        write: false,
        rolldownOptions: {
          input: "src/platform/chrome/missing-entry.ts",
          preserveEntrySignatures: "strict",
        },
      },
    });
    const bundle = Array.isArray(output) ? output[0] : output;
    if (!bundle || !("output" in bundle)) throw new Error("Missing test bundle");
    const chunk = bundle.output.find((item) => item.type === "chunk" && item.isEntry);
    if (chunk?.type !== "chunk") throw new Error("Missing test entry");
    const original = chunk.code;
    const [check] = parseSync("test.js", original).program.body;
    if (check?.type !== "FunctionDeclaration" || !check.id) throw new Error("Missing check");
    const name = check.id.name;
    const renamed = minifySync("test.mjs", original, {
      module: true,
      mangle: { debug: true },
      compress: false,
    }).code;
    expect(renamed).not.toBe(original);
    for (const code of [
      original,
      renamed,
      original.replace(`function ${name}(`, "function id(").replace(`func:${name},`, "func:id,"),
      `${original}function unrelated(${name}) { return ${name} }`,
    ]) {
      writeFileSync(file(js), code);
      expect(scan().findings).toEqual({});
    }

    for (const code of [
      original.slice(check.start, check.end),
      original.replace(".removeItem(", ".getItem("),
      original.replace(".removeItem(", ".setItem("),
      original.replace("window.localStorage", "window.sessionStorage"),
      original.replace(".nonce!==", ".nonce==="),
      original.replace("ISOLATED", "MAIN"),
      original.replace("documentIds", "frameIds"),
      original.replace("try{", "try{if(false)window.localStorage.clear();"),
      `${original}${name}({})`,
      `${original}const another = ${name}`,
      `${original}chrome.scripting.executeScript({func:${name}})`,
      `${original}void window.sessionStorage`,
      `${original}window.localStorage.getItem('another')`,
      `${original}window.__atlEntry`,
    ]) {
      expect(code).not.toBe(original);
      writeFileSync(file(js), code);
      expect(scan().findings).toEqual({ script: 1 });
    }
  });

  it("inspects JavaScript syntax without running the bundle", () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { file, scan } = fixture(temp.path);
    for (const code of [
      "fetch('/')",
      "window['fetch']('/')",
      "navigator.sendBeacon('/')",
      "new XMLHttpRequest()",
      "new WebSocket('/')",
      "new Worker('x')",
      "import('./x')",
      "console.debug(1)",
      "chrome.storage.local.get()",
      "chrome.runtime.onMessage.addListener(listener)",
      "chrome.runtime['sendMessage']('claim-workspace')",
      "other.runtime.sendMessage('claim-workspace')",
      "const send = chrome.runtime.sendMessage",
      "chrome.windows.create({})",
      "chrome.webRequest.onSendHeaders.addListener(listener)",
      "chrome.permissions.getAll()",
      "chrome.permissions.remove({})",
      "globalThis.chrome?.cookies",
      "document.cookie",
      "navigator.clipboard.readText()",
      "localStorage.a=1",
      "sessionStorage.getItem('x')",
      "window['localStorage']",
      "const w=window; w[`sessionStorage`]",
      "window.addEventListener('storage', handler)",
      "addEventListener('storage', handler)",
      "window.onstorage = handler",
      "entry.storageArea",
      "entry.removeItem('key')",
      "indexedDB.open('x')",
      "eval('x')",
      "document.body.innerHTML='x'",
      "const malformed =",
      "const url='https://example.test/x'",
    ]) {
      writeFileSync(file(js), code);
      expect(scan().findings).toEqual({ script: 1 });
    }
  });

  it("rejects production dependencies in either manifest or lock", () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { file, scan } = fixture(temp.path);
    const pkg = JSON.parse(readFileSync(file("package.json"), "utf8"));
    writeFileSync(file("package.json"), JSON.stringify({ ...pkg, dependencies: { sample: "1" } }));
    expect(scan().findings).toEqual({ dependencies: 1 });
    writeFileSync(file("package.json"), JSON.stringify(pkg));
    const lock = JSON.parse(readFileSync(file("package-lock.json"), "utf8"));
    lock.packages["node_modules/sample"] = { version: "1" };
    writeFileSync(file("package-lock.json"), JSON.stringify(lock));
    expect(scan().findings).toEqual({ dependencies: 1 });
  });

  it("rejects recording overrides and unexpected test attachments", () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { file, scan } = fixture(temp.path);
    for (const mode of ["screenshot", "video", "trace"]) {
      const bad = { ...config, projects: [{ use: { ...config.use, [mode]: "on-first-retry" } }] };
      expect(auditPrivacy(temp.path, bad).findings).toEqual({ recording: 1 });
    }
    mkdirSync(file("test-results/failed"), { recursive: true });
    for (const name of ["trace.zip", "screenshot.png", "recording.webm"])
      writeFileSync(file(`test-results/failed/${name}`), "x");
    writeFileSync(file("test-results/failed/error-context.md"), canaries.form);
    expect(scan().findings).toEqual({ artifacts: 3, canaries: 1 });
  });

  it("recognises every supplied canary in a deliberately contaminated synthetic report", () => {
    for (const marker of Object.values(canaries)) {
      expect(countMarkers(JSON.stringify({ extra: marker }))).toBe(1);
    }
    const encoded = Buffer.from(JSON.stringify({ test: canaries.jwt })).toString("base64url");
    expect(countMarkers(`sample.${encoded}.fixture`, [encoded])).toBe(1);
    expect(countMarkers("TEST_A TEST_B")).toBe(0);
  });

  it("keeps parser details, content and paths out of a failing CLI run", () => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "atl-policy-"));
    const { file } = fixture(temp.path);
    writeFileSync(
      file(js),
      `const x = 'https://example.test/${canaries.url}' + ${canaries.rejected} +`,
    );
    mkdirSync(file("test-results"));
    writeFileSync(file(`test-results/${canaries.alias}.log`), canaries.clipboard);
    const result = runCli(temp.path);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr.split("\n").sort()).toEqual([
      "",
      "QA-35 static FAIL",
      "canaries 4",
      "script 1",
    ]);
  });
});
