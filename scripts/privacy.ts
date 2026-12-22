import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type ESTree, parseSync } from "vite";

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
    minimum_chrome_version: "106",
    background: { service_worker: "install.js" },
    action: {
      default_title: "Auth Token Lab",
      default_popup: "popup.html",
      default_icon: { 16: icons[16], 32: icons[32] },
    },
    icons,
    permissions: ["activeTab", "scripting"],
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
  "indexedDB",
  "cookieStore",
  "caches",
  "openDatabase",
]);

function memberKey(node: ESTree.MemberExpression) {
  if (!node.computed && node.property.type === "Identifier") return node.property.name;
  return node.property.type === "Literal" ? String(node.property.value) : "";
}

// Parse the emitted JavaScript without executing it. String labels such as
// "fetch" used to classify performance entries must remain valid.
function safeScript(text: string): boolean {
  if (/sourceMappingURL\s*=/.test(text)) return false;
  const parsed = parseSync("popup.js", text);
  if (parsed.errors.length) return false;
  function inspect(node: ESTree.Node): boolean {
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
              node.arguments.every((arg, index) => {
                if (arg.type === "Literal") return arg.value === args[index];
                return (
                  arg.type === "TemplateLiteral" &&
                  arg.expressions.length === 0 &&
                  arg.quasis.length === 1 &&
                  arg.quasis[0]?.value.cooked === args[index]
                );
              }),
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
  return inspect(parsed.program);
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

// The only allowed install listener opens a fixed local URL. Keep tabs.create
// prohibited in the popup and reject all other worker code in both packages.
const installWorker = `chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("guide.html") });
});`;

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

export function auditPrivacy(
  root: string,
  config: Config,
  extra: readonly string[] = [],
  folder: "dist" | "dist-labs" = "dist",
) {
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

  const dist = join(root, folder);
  probe("files", () => {
    directory(join(root, "public"));
    directory(join(root, "public", "icons"));
    if (
      !isDeepStrictEqual(directory(dist), [
        "assets",
        "guide.css",
        "guide.html",
        "icons",
        "install.js",
        "manifest.json",
        "popup.html",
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
    probe("script", () => bundled("install.js").trim().replaceAll("\r\n", "\n") === installWorker);
    probe("script", () => safeScript(read(join(dist, "assets", js)).toString()));
    return true;
  });
  return { ok: Object.keys(findings).length === 0, findings, devTools };
}
