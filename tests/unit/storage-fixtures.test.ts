import { describe, expect, it } from "vitest";
import manifest from "../../public/manifest.json" with { type: "json" };
import { expiryOffset, storageFixtures } from "../../src/domain/storage-fixtures";

describe("Demo storage fixtures", () => {
  it("uses only bounded example fields and the package asks for no cookies at install", () => {
    // The storage permission is the extension's own memory area. Demo never reads real cookies.
    for (const name of ["cookies", "unlimitedStorage", "browsingData"])
      expect(manifest.permissions).not.toContain(name);
    expect(manifest.optional_permissions).toEqual(["clipboardWrite", "cookies"]);
    const allowed = new Set([
      "store",
      "fixtureKey",
      "siteAlias",
      "pathId",
      "partitionAlias",
      "httpOnly",
      "secure",
      "sameSite",
      "session",
      "expiry",
      "linkId",
    ]);
    const rows = storageFixtures({ cookiePresent: true, cookieExpiry: 1200 }, 696);
    expect(rows).toHaveLength(6);
    for (const entry of rows) {
      expect(entry.siteAlias).toBe("orion.example.test");
      expect(Object.keys(entry).every((key) => allowed.has(key))).toBe(true);
    }
    const session = rows.find((row) => row.fixtureKey === "csrf_hint");
    expect(session).toMatchObject({ store: "Cookies", session: true });
    expect(session).not.toHaveProperty("expiry");
    const locale = rows.find((row) => row.fixtureKey === "ui_locale");
    expect(locale).toMatchObject({ store: "Cookies", session: false, expiry: 2592696 });
  });

  it("scopes the fixture link to the root path and removes only that entry", () => {
    const rows = storageFixtures({ cookiePresent: true }, 696);
    const sessions = rows.filter((row) => row.fixtureKey === "qa_session");
    expect(sessions).toMatchObject([{ pathId: "/", linkId: "A" }, { pathId: "/web" }]);
    expect(sessions[0]).not.toHaveProperty("expiry");
    expect(sessions[1]).not.toHaveProperty("linkId");
    const removed = storageFixtures({ cookiePresent: false, cookieExpiry: 1200 }, 696);
    expect(removed).toEqual(rows.filter((item) => item !== sessions[0]));
  });

  it("computes signed cookie minus JWT expiry in seconds, treating unknowns separately", () => {
    expect(expiryOffset(1200, 1800)).toBe(-600);
    expect(expiryOffset(1800, 1200)).toBe(600);
    expect(expiryOffset(1800, 1800)).toBe(0);
    expect(expiryOffset(0, 0.001)).toBe(-0.001);
    for (const missing of [undefined, Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      expect(expiryOffset(missing, 1800)).toBeNull();
      expect(expiryOffset(1200, missing)).toBeNull();
    }
  });
});
