import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type ESTree, minifySync, parseSync, Visitor } from "vite";

// Synthetic values only. TEST_A and TEST_B are intentional Demo data.
export const canaries = {
  url: "URL_MARKER",
  path: "PATH_MARKER",
  form: "FORM_MARKER",
  token: "TOKEN_MARKER",
  jwt: "JWT_MARKER",
  alias: "ALIAS_MARKER",
  clipboard: "CLIPBOARD_MARKER",
  rejected: "REJECTED_MARKER",
  export: "QA33_MARKER",
  extra: "SYNTHETIC_EXTRA",
  exception: "SYNTHETIC_EXCEPTION",
} as const;

/** Pass full generated synthetic values as extra needles for encoded fixtures. */
export function countMarkers(data: string | Buffer, extra: readonly string[] = []) {
  const text = data.toString();
  let hits = 0;
  for (const needle of new Set([...Object.values(canaries), ...extra])) {
    if (!needle) continue;
    let at = text.indexOf(needle);
    while (at !== -1) {
      hits++;
      at = text.indexOf(needle, at + needle.length);
    }
  }
  return hits;
}

const csp =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; object-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'";
const icons = {
  16: "icons/lab-16.png",
  32: "icons/lab-32.png",
  48: "icons/lab-48.png",
  128: "icons/lab-128.png",
};

function expectedManifest(version: string) {
  return {
    manifest_version: 3,
    name: "Auth Token Lab",
    version,
    description:
      "See which Bearer token your QA tab sends to each API, compare JWT claims and test changes to saved tokens.",
    minimum_chrome_version: "109",
    background: { service_worker: "install.js" },
    action: {
      default_title: "Auth Token Lab",
      default_popup: "popup.html",
      default_icon: { 16: icons[16], 32: icons[32] },
    },
    icons,
    // storage holds tokens in memory only. webRequest observes and never blocks. offscreen
    // hosts the one hidden page that copying from the worker needs.
    permissions: ["activeTab", "offscreen", "scripting", "storage", "webRequest"],
    // Chrome asks when the tester includes cookies or turns on the copy shortcut or automatic copy.
    optional_permissions: ["clipboardWrite", "cookies"],
    // Never granted at install. Chrome asks when the tester allows another API host.
    optional_host_permissions: ["http://*/*", "https://*/*"],
    commands: {
      "copy-latest": {
        suggested_key: { default: "Alt+Shift+C" },
        description: "Copy the latest token for the chosen API",
      },
    },
    content_security_policy: { extension_pages: csp },
  };
}

const remote = /(?:https?|wss?):\/\/(?:[a-z\d]|\[)/i;
const blockedGlobals = new Set([
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "WebTransport",
  "RTCPeerConnection",
  "Worker",
  "SharedWorker",
  "Image",
  "eval",
  "Function",
  "console",
  "importScripts",
  "postMessage",
  "localStorage",
  "sessionStorage",
  "storageArea",
  "onstorage",
  "__atlEntry",
  "getItem",
  "setItem",
  "removeItem",
  "indexedDB",
  "cookieStore",
  "caches",
  "openDatabase",
]);

function memberKey(node: ESTree.MemberExpression) {
  if (!node.computed && node.property.type === "Identifier") return node.property.name;
  return staticText(node.property) ?? "";
}

// Vite can emit static templates in place of string literals.
function staticText(node: ESTree.Node | null | undefined) {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0)
    return node.quasis[0]?.value.cooked;
}

// A view can send only these messages. They carry browser or random IDs, except two that the
// tester fills in for a site change: an entry name, and one token for the packaged worker.
const plainMessages = new Set([
  "claim-workspace",
  "capture-state",
  "capture-pause",
  "capture-resume",
  "capture-stop",
  "capture-forget",
  "capture-raw",
  "capture-bearer",
  "capture-auto-off",
  "shortcut-off",
  "site-state",
  "site-refind",
  "site-reload",
  "site-clear",
]);
const idMessages: Record<string, string[]> = {
  "open-workspace": ["tabId", "windowId", "documentId"],
  "capture-start": ["tabId", "documentId"],
  "capture-select": ["id"],
  "capture-drop": ["id"],
  "capture-read": ["id"],
  "capture-call": ["id"],
  "capture-renew": ["id"],
  "capture-auto": ["id"],
  "site-find": ["tabId", "documentId"],
  "site-locate": ["store", "key"],
  "site-read": ["id"],
  "site-remove": ["id"],
  "site-undo": ["id"],
  "site-write": ["id", "value"],
};

function workspaceMessage(call: ESTree.CallExpression, target: ESTree.MemberExpression) {
  const runtime = target.object;
  if (
    call.optional ||
    target.computed ||
    target.optional ||
    runtime.type !== "MemberExpression" ||
    runtime.computed ||
    runtime.optional ||
    memberKey(runtime) !== "runtime" ||
    runtime.object.type !== "Identifier" ||
    runtime.object.name !== "chrome" ||
    call.arguments.length !== 1
  )
    return false;
  const [message] = call.arguments;
  if (plainMessages.has(staticText(message) ?? "")) return true;
  if (message?.type !== "ArrayExpression") return false;
  const [action, ...ids] = message.elements;
  const fields = idMessages[staticText(action) ?? ""];
  if (!fields || ids.length !== fields.length) return false;
  let source: string | undefined;
  return ids.every((id, index) => {
    if (
      id?.type !== "MemberExpression" ||
      id.computed ||
      id.optional ||
      id.object.type !== "Identifier" ||
      blockedGlobals.has(id.object.name) ||
      memberKey(id) !== fields[index]
    )
      return false;
    source ??= id.object.name;
    return source === id.object.name;
  });
}

// Pin checkEntry and its single ISOLATED caller in platform/chrome/missing-entry.ts.
// Review both before changing this hash. Canonicalize local binding names only.
// Compression would erase unused calls or branches that the audit must reject.
const entryPairHash = "a1ae379d21730e527c98718f6e30ba9ae6a02698262a184fb325223d339f6e73";

function renameBindings(source: string) {
  const result = minifySync("check.mjs", source, { module: true, mangle: true, compress: false });
  if (result.errors.length) throw new Error();
  return result.code;
}

function reviewedEntryCheck(program: ESTree.Program, text: string) {
  const index = program.body.findIndex(
    (node) =>
      node.type === "FunctionDeclaration" &&
      text.slice(node.start, node.end).includes("window.localStorage"),
  );
  const check = program.body[index];
  const caller = program.body[index + 1];
  if (check?.type !== "FunctionDeclaration" || !check.id || caller?.type !== "FunctionDeclaration")
    return;
  const pair = renameBindings(text.slice(check.start, caller.end));
  if (createHash("sha256").update(pair).digest("hex") !== entryPairHash) return;

  // Without its declaration the callback is a free identifier. The scope-aware
  // renamer leaves that reference intact and renames unrelated shadowing locals.
  // Reject direct calls, aliases and any second use outside the pinned caller.
  const rest = renameBindings(`${text.slice(0, check.start)}\n${text.slice(check.end)}`);
  const parsed = parseSync("rest.js", rest);
  if (parsed.errors.length) return;
  const name = check.id.name;
  let uses = 0;
  // A minified binding can coincidentally have the same name as e.g. tab.id.
  const keys = new Set<number>();
  new Visitor({
    MemberExpression(node) {
      if (!node.computed) keys.add(node.property.start);
    },
    Property(node) {
      if (!node.computed && !node.shorthand) keys.add(node.key.start);
    },
    Identifier(node) {
      if (node.name === name && !keys.has(node.start)) uses++;
    },
  }).visit(parsed.program);
  return uses === 1 ? check : undefined;
}

// Parse the emitted JavaScript without executing it. String labels such as
// "fetch" used to classify performance entries must remain valid.
function safeScript(text: string): boolean {
  if (/sourceMappingURL\s*=/.test(text)) return false;
  const parsed = parseSync("popup.js", text, { showSemanticErrors: true });
  if (parsed.errors.length) return false;
  const program = parsed.program;
  const approvedCheck = reviewedEntryCheck(program, text);
  function inspect(node: ESTree.Node): boolean {
    if (node === approvedCheck) return true;
    switch (node.type) {
      case "ImportDeclaration":
      case "ImportExpression":
      case "ExportAllDeclaration":
        return false;
      case "ExportNamedDeclaration":
        if (node.source) return false;
        break;
      case "Identifier":
        if (blockedGlobals.has(node.name)) return false;
        break;
      case "Literal":
        if (typeof node.value === "string" && remote.test(node.value)) return false;
        break;
      case "TemplateElement":
        if (remote.test(node.value.cooked ?? node.value.raw)) return false;
        break;
      case "CallExpression": {
        const target = node.callee;
        if (
          staticText(node.arguments[0]) === "storage" &&
          ((target.type === "MemberExpression" && memberKey(target) === "addEventListener") ||
            (target.type === "Identifier" && target.name === "addEventListener"))
        )
          return false;
        if (target.type === "MemberExpression" && memberKey(target) === "sendMessage")
          return workspaceMessage(node, target);
        if (
          target.type !== "MemberExpression" ||
          target.object.type !== "Identifier" ||
          target.object.name !== "window" ||
          memberKey(target) !== "open"
        )
          break;
        // Both destinations are fixed. Vite can emit static templates.
        const approved = [
          ["popup.html#workspace", "_blank", "popup,noopener,noreferrer,width=540,height=750"],
          ["guide.html", "_blank", "noopener,noreferrer"],
        ];
        return (
          !target.computed &&
          !target.optional &&
          !node.optional &&
          approved.some(
            (args) =>
              node.arguments.length === args.length &&
              node.arguments.every((arg, index) => staticText(arg) === args[index]),
          )
        );
      }
      case "MemberExpression": {
        const owner =
          node.object.type === "Identifier"
            ? node.object.name
            : node.object.type === "MemberExpression"
              ? memberKey(node.object)
              : "";
        const key = memberKey(node);
        if (
          !key &&
          ["chrome", "browser", "window", "globalThis", "document", "navigator"].includes(owner)
        )
          return false;
        if (
          blockedGlobals.has(key) ||
          [
            "sendBeacon",
            "serviceWorker",
            "postMessage",
            "innerHTML",
            "outerHTML",
            "insertAdjacentHTML",
          ].includes(key)
        )
          return false;
        if (
          ["chrome", "browser"].includes(owner) &&
          !["tabs", "scripting", "runtime", "permissions"].includes(key)
        )
          return false;
        if (owner === "document" && ["cookie", "write", "writeln"].includes(key)) return false;
        if (owner === "window" && key === "open") return false;
        if (owner === "tabs" && ["create", "update", "connect", "captureVisibleTab"].includes(key))
          return false;
        if (owner === "runtime" && ["connect", "sendNativeMessage", "onMessage"].includes(key))
          return false;
        if (owner === "permissions" && !["request", "contains"].includes(key)) return false;
        if (owner === "clipboard" && key !== "writeText") return false;
        if (key === "readText" || key === "sendMessage" || key === "connectNative") return false;
        break;
      }
    }
    return Object.values(node).every(visit);
  }
  function visit(child: unknown): boolean {
    if (Array.isArray(child)) return child.every(visit);
    return (
      !child || typeof child !== "object" || !("type" in child) || inspect(child as ESTree.Node)
    );
  }
  return inspect(program);
}

function safeMarkup(html: string, js: string, css: string) {
  const script = `<script type="module" crossorigin src="./assets/${js}"></script>`;
  const link = `<link rel="stylesheet" crossorigin href="./assets/${css}">`;
  if (!html.includes(script) || !html.includes(link)) return false;
  return inertMarkup(html.replace(script, "").replace(link, ""));
}

function inertMarkup(shell: string) {
  if (
    /<\s*(script|style|base|embed|object|iframe|form|frame)\b|\s(?:style|on\w+|srcset|http-equiv|action|poster|ping|xlink:href)\s*=/i.test(
      shell,
    )
  )
    return false;
  const stripped = shell.replace(
    /\s(?:href|src)="(?:\.\/|\/)icons\/lab-(?:16|32|48|128)\.png"/g,
    "",
  );
  return !/\s(?:src|href)\s*=|(?:javascript|data):|\/\//i.test(stripped);
}

function safeGuide(html: string) {
  const links = [
    '<link rel="stylesheet" href="./guide.css">',
    '<a class="button" href="./popup.html#example" target="_blank" rel="noopener noreferrer">',
    '<a class="button secondary" href="./popup.html#demo" target="_blank" rel="noopener noreferrer">',
  ];
  let shell = html;
  for (const link of links) {
    if (!shell.includes(link)) return false;
    shell = shell.replace(link, "");
  }
  if (/<\s*(input|textarea|select|svg|video|audio|source)\b/i.test(shell)) return false;
  return inertMarkup(shell.replace(/\shref="#[a-z-]+"/g, ""));
}

// Pin the reviewed worker files in the build: the guide launcher with the one-time
// workspace handoff, the token capture for a tab the tester enables, the changes to a
// site's own storage, and the hidden page that copies.
// Recheck each file in public before updating its SHA-256 (LF line endings).
export const workerHashes = {
  "install.js": "857f0deb9a0c6f7a44b05f1ea3d587cd8b7d87dc999d06c2014b69a2d7133272",
  "site-tokens.js": "c5cf973a71663934b8a90fe5a575df4421b7727156838a889cdfb1ab5d4423e9",
  "copy.html": "32c428448258182f0ca86566a62d9d1d94a5ec4f405a0f6e7c85de3d56747bd4",
  "copy.js": "e1548c45929d631d64bf408ffecd355d788b872a573f41eaa179a0ac33880a20",
  "capture.js": "a3c14bd42f3fe1acf1cbc6d65ff9a7e17520bf240bad574b4c6f8b8294b55bcc",
};

function localStyles(css: string) {
  return !/@import|url\s*\(|image-set\s*\(|sourceMappingURL|\/\//i.test(css);
}

type Recording = Partial<Record<"trace" | "video" | "screenshot", unknown>>;
type Config = { use?: Recording; projects?: { use?: Recording }[] };

function noRecording(config: Config) {
  const off = (settings: Recording = {}) =>
    settings.trace === "off" && settings.video === "off" && settings.screenshot === "off";
  return (
    off(config.use) &&
    (config.projects ?? []).every((project) => off({ ...config.use, ...project.use }))
  );
}

const channels = [
  "dependencies",
  "recording",
  "artifacts",
  "files",
  "manifest",
  "markup",
  "script",
  "styles",
  "canaries",
] as const;
type Channel = (typeof channels)[number];
type Findings = Partial<Record<Channel, number>>;

export function auditPrivacy(root: string, config: Config, extra: readonly string[] = []) {
  const findings: Findings = {};
  let devTools = 0;
  function add(channel: Channel, n = 1) {
    if (n) findings[channel] = (findings[channel] ?? 0) + n;
  }
  function probe(channel: Channel, check: () => boolean) {
    try {
      if (!check()) add(channel);
    } catch {
      // Paths, parser diagnostics and exception messages are untrusted.
      add(channel);
    }
  }
  function directory(path: string) {
    if (!lstatSync(path).isDirectory()) throw new Error();
    return readdirSync(path).sort();
  }
  function read(path: string) {
    const stat = lstatSync(path);
    if (!stat.isFile() || !stat.size || stat.size > 4_194_304) throw new Error();
    const data = readFileSync(path);
    add("canaries", countMarkers(data, extra));
    return data;
  }
  function inspectArtifacts(folder: string): void {
    if (!lstatSync(folder, { throwIfNoEntry: false })) return;
    for (const name of directory(folder)) {
      add("canaries", countMarkers(name, extra));
      const path = join(folder, name);
      if (lstatSync(path).isDirectory()) {
        inspectArtifacts(path);
      } else {
        if (!/\.(?:json|txt|md|log)$/.test(name)) add("artifacts");
        else read(path);
      }
    }
  }
  probe("recording", () => noRecording(config));
  for (const folder of ["test-results", "playwright-report", "blob-report"]) {
    probe("artifacts", () => {
      inspectArtifacts(join(root, folder));
      return true;
    });
  }
  let version = "";
  probe("dependencies", () => {
    const pkg = JSON.parse(read(join(root, "package.json")).toString());
    const lock = JSON.parse(read(join(root, "package-lock.json")).toString());
    const entry = lock.packages[""];
    version = pkg.version;
    devTools = Object.keys(pkg.devDependencies).length;
    return (
      /^\d+\.\d+\.\d+$/.test(version) &&
      entry.version === version &&
      lock.lockfileVersion === 3 &&
      isDeepStrictEqual(entry.devDependencies, pkg.devDependencies) &&
      [
        "dependencies",
        "optionalDependencies",
        "peerDependencies",
        "bundleDependencies",
        "bundledDependencies",
      ].every((key) => !(key in pkg) && !(key in entry)) &&
      Object.entries(lock.packages).every(
        ([name, item]) => !name || (item as { dev?: boolean }).dev === true,
      )
    );
  });

  const dist = join(root, "dist");
  probe("files", () => {
    directory(join(root, "public"));
    directory(join(root, "public", "icons"));
    if (
      !isDeepStrictEqual(directory(dist), [
        "assets",
        "capture.js",
        "copy.html",
        "copy.js",
        "guide.css",
        "guide.html",
        "icons",
        "install.js",
        "manifest.json",
        "popup.html",
        "site-tokens.js",
      ])
    )
      return false;
    const assets = directory(join(dist, "assets"));
    const js = assets.find((name) => /^popup-[\w-]+\.js$/.test(name));
    const css = assets.find((name) => /^popup-[\w-]+\.css$/.test(name));
    if (assets.length !== 2 || !js || !css) return false;
    if (
      !isDeepStrictEqual(
        directory(join(dist, "icons")).map((name) => `icons/${name}`),
        Object.values(icons).sort(),
      )
    )
      return false;
    for (const icon of Object.values(icons)) {
      if (!read(join(dist, icon)).equals(read(join(root, "public", icon)))) return false;
    }
    probe("manifest", () => {
      const built = read(join(dist, "manifest.json"));
      return (
        built.equals(read(join(root, "public", "manifest.json"))) &&
        isDeepStrictEqual(JSON.parse(built.toString()), expectedManifest(version))
      );
    });
    probe("markup", () => safeMarkup(read(join(dist, "popup.html")).toString(), js, css));
    function bundled(name: string) {
      const built = read(join(dist, name));
      if (!built.equals(read(join(root, "public", name)))) throw new Error();
      return built.toString();
    }
    probe("markup", () => safeGuide(bundled("guide.html")));
    probe("styles", () => localStyles(bundled("guide.css")));
    probe("styles", () => localStyles(read(join(dist, "assets", css)).toString()));
    for (const [name, hash] of Object.entries(workerHashes))
      probe("script", () => {
        const worker = bundled(name).replaceAll("\r\n", "\n");
        return createHash("sha256").update(worker).digest("hex") === hash;
      });
    probe("script", () => safeScript(read(join(dist, "assets", js)).toString()));
    return true;
  });
  return { ok: Object.keys(findings).length === 0, findings, devTools };
}
