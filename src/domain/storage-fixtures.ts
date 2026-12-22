import { isTime } from "./time";

export const stores = ["Cookies", "Local", "Session"] as const;
const siteAlias = "orion.example.test";

type Identity = { fixtureKey: string; siteAlias: string };
export type CookieFixture = Identity & {
  store: "Cookies";
  pathId: "/" | "/web";
  partitionAlias: "Unpartitioned";
  secure: boolean;
  httpOnly: boolean;
  sameSite: "Lax" | "Strict";
  session: boolean;
  expiry?: number;
  linkId?: "A";
};

export type StorageFixture = CookieFixture | (Identity & { store: "Local" | "Session" });

type RootCookie = { cookiePresent: boolean; cookieExpiry?: number };

// Match an entry by its store and scope as well as its key. Only the root fixture is linked.
export function storageFixtures(root: RootCookie, openedAt: number): StorageFixture[] {
  const base: CookieFixture = {
    store: "Cookies",
    fixtureKey: "qa_session",
    siteAlias,
    pathId: "/",
    partitionAlias: "Unpartitioned",
    secure: true,
    httpOnly: true,
    sameSite: "Lax",
    session: false,
  };
  const rows: StorageFixture[] = [];
  if (root.cookiePresent) {
    const linked: CookieFixture = { ...base, linkId: "A" };
    if (isTime(root.cookieExpiry)) linked.expiry = root.cookieExpiry;
    rows.push(linked);
  }
  rows.push(
    { ...base, pathId: "/web" },
    { ...base, fixtureKey: "csrf_hint", session: true, httpOnly: false, sameSite: "Strict" },
    { ...base, fixtureKey: "ui_locale", httpOnly: false, expiry: openedAt + 30 * 86400 },
    { store: "Local", fixtureKey: "reports_access", siteAlias },
    { store: "Session", fixtureKey: "web_access", siteAlias },
  );
  return rows;
}

// Positive offsets mean the cookie expires later. An absent date is never zero.
export function expiryOffset(cookie: number | undefined, jwt: number | undefined) {
  if (!isTime(cookie) || !isTime(jwt)) return null;
  return (Math.round(cookie * 1000) - Math.round(jwt * 1000)) / 1000;
}
