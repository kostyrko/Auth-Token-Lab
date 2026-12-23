import { describe, expect, it } from "vitest";
import { version } from "../../package.json";
import manifest from "../../public/manifest.json";
import { validatePackage } from "../../scripts/validate-package";

describe("extension package", () => {
  it("declares only the reviewed permissions and no host access at install", () => {
    expect(manifest).toEqual({
      manifest_version: 3,
      name: "Auth Token Lab",
      version,
      description: expect.any(String),
      minimum_chrome_version: "109",
      background: { service_worker: "install.js" },
      action: {
        default_title: "Auth Token Lab",
        default_popup: "popup.html",
        default_icon: { "16": "icons/lab-16.png", "32": "icons/lab-32.png" },
      },
      icons: {
        "16": "icons/lab-16.png",
        "32": "icons/lab-32.png",
        "48": "icons/lab-48.png",
        "128": "icons/lab-128.png",
      },
      permissions: ["activeTab", "offscreen", "scripting", "storage", "webRequest"],
      optional_permissions: ["clipboardWrite", "cookies"],
      commands: {
        "copy-latest": {
          suggested_key: { default: "Alt+Shift+C" },
          description: "Copy the latest token for the chosen API",
        },
      },
      optional_host_permissions: ["http://*/*", "https://*/*"],
      content_security_policy: { extension_pages: expect.any(String) },
    });
  });

  it("requires a store description at the top level, independently of the shortcut", () => {
    for (const description of [undefined, "  ", "x".repeat(133)]) {
      const invalid = JSON.parse(JSON.stringify({ ...manifest, description }));
      expect(() => validatePackage("dist", invalid)).toThrow("Chrome Web Store descriptions");
    }
    expect(() =>
      validatePackage("dist", { ...manifest, description: "x".repeat(132) }),
    ).not.toThrow();
  });

  it("restricts scripts, styles and images to the package and blocks connections", () => {
    const directives = manifest.content_security_policy.extension_pages.split(/;\s*/);
    expect(directives.sort()).toEqual([
      "base-uri 'none'",
      "connect-src 'none'",
      "default-src 'none'",
      "form-action 'none'",
      "img-src 'self'",
      "object-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
    ]);
  });

  it("rejects a missing popup on a copy and still accepts the original package", () => {
    const invalid = structuredClone(manifest);
    invalid.action.default_popup = "missing-popup.html";

    expect(() => validatePackage("dist", invalid)).toThrow(
      "Missing or empty extension file: missing-popup.html",
    );
    expect(() => validatePackage("dist", manifest)).not.toThrow();
  });
});
