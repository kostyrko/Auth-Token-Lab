// Finds the tokens a QA site keeps in local storage, session storage, cookies and IndexedDB.
// Changes one of them when the tester confirms it. IndexedDB is only ever read.
//
// - Works on one tab and one site, chosen by the tester. Any other site is refused.
// - Finding tokens changes nothing. Only values that look like tokens leave the page.
// - Every change keeps the previous value, so it can be undone while the entry is untouched.
// - Values stay in storage.session, which is memory. Nothing is written to disk or sent.
// It shares siteOf, opaqueId, isActive, hostChecks and releaseHosts with capture.js.
const siteKey = "site";
const siteLimit = {
  entries: 40,
  changes: 10,
  value: 16 * 1024,
  idle: 60 * 60 * 1000,
  scan: { databases: 20, records: 200, time: 3000 },
};
const tokenName =
  /^(?!.*(?:csrf|xsrf|expir|type|ttl))(?:.*(?:token|jwt|bearer).*|(?:.*[_.:-])?(?:auth|session|sid)(?:[_.:-].*)?)$/i;
const tokenJwt = /^(?:bearer +)?eyJ[\w-]+\.[\w-]*(?:\.[\w-]*){1,3}$/i;
const tokenText = /^(?!\d+$)(?:bearer +)?[\x21-\x7e]{8,}$/i;

let siteWork = null;
const siteReady = chrome.storage.session.get(siteKey).then(
  (saved) => {
    siteWork ??= saved[siteKey] ?? null;
  },
  () => {},
);
hostChecks.push(async () => {
  await siteReady;
  return !!siteWork?.cookies;
});
const saveSite = () => chrome.storage.session.set({ [siteKey]: siteWork }).catch(() => {});

// Chrome serialises this function alone and runs it in the QA page. It has three jobs:
// find token-like values, read one entry, or replace one entry that is still unchanged.
function pageStorage(request) {
  try {
    if (window.top !== window || location.origin !== request.origin) return { error: "away" };
    const areas = { local: window.localStorage, session: window.sessionStorage };
    // Apps often save JSON, a quoted string, or JSON inside JSON.
    const parse = (text) => {
      if (!/^\s*[{["]/.test(text)) return undefined;
      try {
        return JSON.parse(text);
      } catch {
        return undefined;
      }
    };
    const leaf = (node, path) => {
      const inner = typeof node === "string" ? parse(node) : undefined;
      if (inner !== undefined) return leaf(inner, path);
      if (!path.length) return typeof node === "string" ? node : null;
      if (!node || typeof node !== "object" || !Object.hasOwn(node, path[0])) return null;
      return leaf(node[path[0]], path.slice(1));
    };
    const change = (node, path, value) => {
      const inner = typeof node === "string" ? parse(node) : undefined;
      // Replacing a whole JSON entry stores the new text as it is, without quotes.
      if (inner !== undefined && (path.length || typeof inner === "string"))
        return JSON.stringify(change(inner, path, value));
      if (!path.length) return value;
      const copy = Array.isArray(node) ? [...node] : { ...node };
      if (path.length === 1 && value === null) delete copy[path[0]];
      else copy[path[0]] = change(node[path[0]], path.slice(1), value);
      return copy;
    };

    if (request.action === "find") {
      const [name, jwt, text] = request.patterns.map((source) => new RegExp(source, "i"));
      const found = [];
      let limited = false;
      const walk = (node, path, store, key) => {
        if (typeof node === "string") {
          const inner = parse(node);
          if (inner !== undefined) return walk(inner, path, store, key);
          const label = path.at(-1) ?? key;
          if (
            node.length > request.limit ||
            !(jwt.test(node) || (name.test(label) && text.test(node)))
          )
            return;
          if (found.length < request.entries) found.push({ store, key, path, value: node });
          else limited = true;
        } else if (node && typeof node === "object" && path.length < 6) {
          for (const [part, child] of Object.entries(node))
            if (part !== "__proto__") walk(child, [...path, part], store, key);
        }
      };
      for (const [store, area] of Object.entries(areas))
        for (let i = 0; i < area.length; i++) {
          const key = area.key(i);
          if (key !== null) walk(area.getItem(key) ?? "", [], store, key);
        }
      return { found, limited };
    }

    const area = areas[request.store];
    const raw = area.getItem(request.key);
    if (request.action === "read")
      return {
        raw,
        value:
          raw === null ? null : (leaf(raw, request.path) ?? (request.path.length ? null : raw)),
      };
    if (request.action !== "replace") return { error: "away" };
    // Compare first. The app may have renewed its token since the tester looked.
    // Chrome drops null fields on the way here and back, so a missing one means null.
    if (raw !== (request.expected ?? null)) return { error: "changed" };
    let next = request.value ?? null;
    if (raw !== null && !request.restore && (next !== null || request.path.length))
      next = change(raw, request.path, next);
    if (next === null) area.removeItem(request.key);
    else area.setItem(request.key, next);
    return area.getItem(request.key) === next ? { after: next } : { error: "failed" };
  } catch {
    return { error: "failed" };
  }
}

// Chrome serialises this function alone too. It reads the page's IndexedDB databases, where
// sign-in libraries such as Firebase keep tokens. Every transaction is read-only.
async function pageDatabases(request) {
  if (window.top !== window || location.origin !== request.origin) return { error: "away" };
  const deadline = Date.now() + request.time;
  const settled = (work) =>
    new Promise((resolve, reject) => {
      work.onsuccess = () => resolve(work.result);
      work.onerror = () => reject(work.error);
    });
  const open = (name) =>
    new Promise((resolve, reject) => {
      const work = indexedDB.open(name);
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        reject(new Error());
      }, 1000);
      // A missing database must stay missing. Opening it would otherwise create it.
      work.onupgradeneeded = () => work.transaction.abort();
      work.onerror = () => {
        clearTimeout(timer);
        reject(work.error);
      };
      work.onsuccess = () => {
        clearTimeout(timer);
        const db = work.result;
        // Never hold up the app when it wants to upgrade or delete its database.
        db.onversionchange = () => db.close();
        if (late) db.close();
        else resolve(db);
      };
    });
  const parse = (text) => {
    if (!/^\s*[{["]/.test(text)) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  };
  const plain = (node) =>
    Array.isArray(node) || [Object.prototype, null].includes(Object.getPrototypeOf(node));

  if (request.action === "read") {
    let db;
    try {
      const { name, store, id } = request.record;
      db = await open(name);
      if (!db.objectStoreNames.contains(store)) return { value: null };
      let node = await settled(db.transaction(store).objectStore(store).get(id));
      const unwrap = () => {
        for (let inner = node; typeof inner === "string"; ) {
          inner = parse(inner);
          if (inner !== undefined) node = inner;
        }
      };
      for (const part of request.path) {
        unwrap();
        if (!node || typeof node !== "object" || !Object.hasOwn(node, part)) return { value: null };
        node = node[part];
      }
      unwrap();
      return { value: typeof node === "string" ? node : null };
    } catch {
      return { value: null };
    } finally {
      db?.close();
    }
  }

  const [name, jwt, text] = request.patterns.map((source) => new RegExp(source, "i"));
  const found = [];
  let limited = false;
  const walk = (node, path, record, key) => {
    if (typeof node === "string") {
      const inner = parse(node);
      if (inner !== undefined) return walk(inner, path, record, key);
      const label = path.at(-1) ?? String(record.id);
      if (node.length > request.limit || !(jwt.test(node) || (name.test(label) && text.test(node))))
        return;
      if (found.length < request.entries)
        found.push({ store: "indexeddb", key, path, record, value: node });
      else limited = true;
    } else if (node && typeof node === "object" && plain(node) && path.length < 6) {
      for (const [part, child] of Object.entries(node))
        if (part !== "__proto__") walk(child, [...path, part], record, key);
    }
  };
  const databases = await indexedDB.databases().catch(() => []);
  if (databases.length > request.databases) limited = true;
  for (const info of databases.slice(0, request.databases)) {
    if (Date.now() > deadline) {
      limited = true;
      break;
    }
    let db;
    try {
      db = await open(info.name);
      for (const store of db.objectStoreNames) {
        let left = request.records;
        const cursor = db.transaction(store).objectStore(store).openCursor();
        await new Promise((resolve) => {
          cursor.onerror = resolve;
          cursor.onsuccess = () => {
            const item = cursor.result;
            if (!item) return resolve();
            if (!left-- || Date.now() > deadline) {
              limited = true;
              return resolve();
            }
            const id = item.primaryKey;
            // Other kinds of key can't be passed on to read the record again.
            if (typeof id === "string" || Number.isFinite(id))
              walk(
                item.value,
                [],
                { name: info.name, store, id },
                [info.name, store, id].join(" › "),
              );
            item.continue();
          };
        });
      }
    } catch {
      // Blocked, encrypted or removed in the meantime. The other databases still count.
      limited = true;
    } finally {
      db?.close();
    }
  }
  return { found, limited };
}

async function siteTab() {
  const tab = await chrome.tabs.get(siteWork.tabId).catch(() => null);
  return tab?.url && siteOf(tab.url)?.origin === siteWork.origin ? tab : null;
}
async function inPage(request, func = pageStorage) {
  const frames = await chrome.scripting
    .executeScript({
      target: { tabId: siteWork.tabId, frameIds: [0] },
      world: "ISOLATED",
      func,
      args: [{ ...request, origin: siteWork.origin }],
    })
    .catch(() => []);
  return frames[0]?.result ?? { error: "away" };
}

const cookieAccess = () =>
  chrome.permissions
    .contains({ permissions: ["cookies"], origins: [siteWork.pattern] })
    .then((allowed) => allowed && !!chrome.cookies)
    .catch(() => false);
const sameCookie = (a, b) =>
  a.name === b.name &&
  a.domain === b.domain &&
  a.path === b.path &&
  a.partitionKey?.topLevelSite === b.partitionKey?.topLevelSite &&
  !!a.partitionKey?.hasCrossSiteAncestor === !!b.partitionKey?.hasCrossSiteAncestor;

// Chrome 119 and later can also list partitioned cookies. Keep the ones for this site as the
// page in the tab, not those another site gets when it embeds this one.
async function listCookies(filter) {
  const { protocol, hostname } = new URL(siteWork.origin);
  const own = ({ partitionKey }) => {
    if (!partitionKey) return true;
    const top = siteOf(partitionKey.topLevelSite ?? "") && new URL(partitionKey.topLevelSite);
    return (
      !!top &&
      top.protocol === protocol &&
      (hostname === top.hostname || hostname.endsWith(`.${top.hostname}`))
    );
  };
  try {
    return (await chrome.cookies.getAll({ ...filter, partitionKey: {} })).filter(own);
  } catch {
    return chrome.cookies.getAll(filter);
  }
}

// Cookies for this page, plus cookies of this exact host that only apply to another path,
// such as a refresh cookie limited to /auth.
async function siteCookies() {
  const { hostname } = new URL(siteWork.origin);
  const tab = await siteTab();
  if (!tab) return [];
  const [page, host] = await Promise.all([
    listCookies({ url: tab.url }),
    listCookies({ domain: hostname }),
  ]);
  const own = host.filter(
    (cookie) =>
      cookie.domain.replace(/^\./, "") === hostname &&
      !page.some((other) => sameCookie(cookie, other)),
  );
  return [...page, ...own];
}
const readCookie = async (entry) =>
  (await siteCookies().catch(() => [])).find((cookie) => sameCookie(cookie, entry.cookie)) ?? null;

function cookieDetails(cookie) {
  const { name, value, path, secure, httpOnly, sameSite, storeId } = cookie;
  return {
    url: `${secure ? "https" : "http"}://${cookie.domain.replace(/^\./, "")}${path}`,
    name,
    value,
    path,
    secure,
    httpOnly,
    sameSite,
    ...(storeId ? { storeId } : {}),
    ...(cookie.hostOnly ? {} : { domain: cookie.domain }),
    ...(cookie.expirationDate ? { expirationDate: cookie.expirationDate } : {}),
    ...(cookie.partitionKey ? { partitionKey: cookie.partitionKey } : {}),
  };
}
async function writeCookie(entry, next) {
  const { url, name, partitionKey } = cookieDetails(next ?? entry.cookie);
  await (next
    ? chrome.cookies.set(cookieDetails(next))
    : chrome.cookies.remove({ url, name, ...(partitionKey ? { partitionKey } : {}) })
  ).catch(() => {});
  const now = await readCookie(entry);
  return (now?.value ?? null) === (next?.value ?? null);
}

const entryOf = (id) => siteWork?.entries?.find((entry) => entry.id === id);
const sameEntry = (a, b) =>
  a.store === b.store &&
  a.key === b.key &&
  (!a.cookie || !b.cookie || sameCookie(a.cookie, b.cookie));

async function findTokens() {
  const known = siteWork.entries;
  const search = {
    action: "find",
    patterns: [tokenName.source, tokenJwt.source, tokenText.source],
    limit: siteLimit.value,
    entries: siteLimit.entries,
  };
  const page = await inPage(search);
  if (page.error) return page.error;
  const saved = await inPage({ ...search, ...siteLimit.scan }, pageDatabases);
  const found = page.found.map(({ value, ...entry }) => ({ ...entry, value }));
  siteWork.cookies = await cookieAccess();
  if (siteWork.cookies)
    for (const cookie of await siteCookies().catch(() => []))
      if (
        tokenJwt.test(cookie.value) ||
        (tokenName.test(cookie.name) && tokenText.test(cookie.value))
      )
        found.push({ store: "cookie", key: cookie.name, path: [], cookie, value: cookie.value });
  // Last, because these can only be read. Entries that can be changed keep their place.
  found.push(...(saved.found ?? []));
  siteWork.limited = page.limited || !!saved.limited || found.length > siteLimit.entries;
  siteWork.entries = found.slice(0, siteLimit.entries).map((entry) => {
    const before = known.find(
      (old) => sameEntry(old, entry) && old.path.join("\n") === entry.path.join("\n"),
    );
    return { ...entry, id: before?.id ?? opaqueId() };
  });
}

async function readEntry(entry) {
  if (entry.store === "cookie") {
    if (!(await cookieAccess())) return { error: "away" };
    const cookie = await readCookie(entry);
    if (cookie) entry.cookie = cookie;
    entry.missing = !cookie;
    entry.raw = entry.value = cookie?.value ?? null;
  } else if (entry.store === "indexeddb") {
    const { record, path } = entry;
    const now = await inPage({ action: "read", record, path }, pageDatabases);
    if (now.error) return now;
    entry.value = now.value ?? null;
  } else {
    const now = await inPage({ action: "read", ...entry });
    if (now.error) return now;
    entry.raw = now.raw ?? null;
    entry.value = now.value ?? null;
  }
  return entry;
}

/** value null removes the entry, or only the field when the token sits inside JSON. */
async function changeEntry(entry, value) {
  // Never written here. A record can belong to a sign-in library that rewrites it.
  if (entry.store === "indexeddb") return "failed";
  if (entry.raw === undefined) return "changed";
  const previous = siteWork.changes.find((change) => sameEntry(change, entry));
  if (!previous && siteWork.changes.length >= siteLimit.changes) return "full";
  // Keep the prefix if the app stores one. The tester supplies the token only.
  const prefix = /^bearer +/i.exec(entry.value ?? "")?.[0] ?? "";
  const next = value === null ? null : prefix + value;
  const before = { raw: entry.raw, cookie: entry.missing ? null : entry.cookie };
  let after = next;
  if (entry.store === "cookie") {
    if (!(await cookieAccess()) || !(await siteTab())) return "away";
    if (((await readCookie(entry))?.value ?? null) !== entry.raw) return "changed";
    if (!(await writeCookie(entry, next === null ? null : { ...entry.cookie, value: next })))
      return "failed";
  } else {
    const { store, key, path } = entry;
    const done = await inPage({
      action: "replace",
      store,
      key,
      path,
      expected: entry.raw,
      value: next,
    });
    if (done.error) return done.error;
    after = done.after ?? null;
  }
  if (previous && previous.after === before.raw) previous.after = after;
  else {
    siteWork.changes = siteWork.changes.filter((change) => change !== previous);
    const { store, key, cookie } = entry;
    const kind = before.raw === null ? "added" : value === null ? "removed" : "replaced";
    siteWork.changes.unshift({ id: opaqueId(), store, key, cookie, before, after, kind });
  }
  // One entry can hold several tokens. Read them all again, so the next change is not refused.
  for (const other of siteWork.entries) if (sameEntry(other, entry)) await readEntry(other);
  return "done";
}

async function undoChange(change) {
  const { store, key, before, after } = change;
  if (store === "cookie") {
    if (!(await cookieAccess()) || !(await siteTab())) return "away";
    if (((await readCookie(change))?.value ?? null) !== after) return "changed";
    if (!(await writeCookie(change, before.cookie))) return "failed";
  } else {
    const done = await inPage({
      action: "replace",
      store,
      key,
      path: [],
      expected: after,
      value: before.raw,
      restore: true,
    });
    if (done.error) return done.error;
  }
  siteWork.changes = siteWork.changes.filter((other) => other !== change);
  return "done";
}

function describeSite(result) {
  if (!siteWork) return { status: "off" };
  if (siteWork.status === "closed") return { status: "closed", host: siteWork.host };
  const { tabId, host, origin, cookies, limited } = siteWork;
  const latest = isActive() || capture?.status === "paused" ? capture.apis : [];
  return {
    status: "on",
    tabId,
    host,
    origin,
    cookies,
    limited,
    ...(result ? { result } : {}),
    // No values here. A view asks for each value it needs to show or copy.
    entries: siteWork.entries.map(({ id, store, key, path, cookie, value }) => ({
      id,
      store,
      key,
      path,
      present: value !== null,
      // Which APIs were last sent this same value, if token reading is on.
      apis: latest
        .filter((api) => {
          const sent = capture.tokens[api.token]?.value;
          return !!sent && sent === value?.replace(/^bearer +/i, "");
        })
        .map((api) => api.id),
      ...(cookie
        ? {
            cookie: {
              domain: cookie.domain,
              path: cookie.path,
              httpOnly: cookie.httpOnly,
              secure: cookie.secure,
              expires: cookie.expirationDate ?? null,
              partitioned: !!cookie.partitionKey,
            },
          }
        : {}),
    })),
    changes: siteWork.changes.map(({ id, store, key, kind }) => ({ id, store, key, kind })),
  };
}

async function endSite(closed) {
  if (!siteWork) return;
  siteWork = closed ? { status: "closed", host: siteWork.host } : null;
  await saveSite();
  await chrome.permissions.remove({ permissions: ["cookies"] }).catch(() => {});
  // Token reading may still need the same hosts. It releases them when it ends.
  if (!isActive() && capture?.status !== "paused") await releaseHosts();
}

const siteActions = {
  "site-state": () => {},
  "site-find": async (tabId, documentId) => {
    if (documentId) {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      const site = tab?.url && siteOf(tab.url);
      if (!site) return "away";
      if (siteWork?.tabId !== tabId || siteWork.origin !== site.origin)
        siteWork = { tabId, ...site, cookies: false, limited: false, entries: [], changes: [] };
    }
    return siteWork?.entries ? findTokens() : "away";
  },
  "site-locate": async (store, key) => {
    if (!siteWork?.entries) return "away";
    const entry = { id: opaqueId(), store, key, path: [], value: null };
    if (store === "cookie") {
      if (!(await cookieAccess())) return "away";
      const { hostname, protocol } = new URL(siteWork.origin);
      const existing = (await siteCookies()).find((cookie) => cookie.name === key);
      entry.cookie = existing ?? {
        name: key,
        domain: hostname,
        hostOnly: true,
        path: "/",
        secure: protocol === "https:",
        httpOnly: false,
        sameSite: "lax",
      };
    }
    const known = siteWork.entries.find((old) => sameEntry(old, entry) && !old.path.length);
    if (known) entry.id = known.id;
    const now = await readEntry(entry);
    if (now.error) return now.error;
    siteWork.entries = [entry, ...siteWork.entries.filter((old) => old !== known)];
    return "located";
  },
  "site-write": async (id, value) => {
    const entry = entryOf(id);
    return entry ? changeEntry(entry, value) : "changed";
  },
  "site-remove": async (id) => {
    const entry = entryOf(id);
    return entry ? changeEntry(entry, null) : "changed";
  },
  "site-undo": async (id) => {
    const change = siteWork?.changes?.find((item) => item.id === id);
    const result = change ? await undoChange(change) : "changed";
    if (result === "done") await findTokens();
    return result;
  },
  "site-reload": async () => {
    if (!siteWork?.entries || !(await siteTab())) return "away";
    await chrome.tabs.reload(siteWork.tabId).catch(() => {});
    return "done";
  },
  "site-clear": () => endSite(false),
};

async function handleSite(message) {
  await Promise.all([siteReady, captureReady]);
  if (siteWork?.viewed && Date.now() - siteWork.viewed > siteLimit.idle) await endSite(false);
  const [action, ...values] = [message].flat();
  if (action === "site-read") {
    const entry = entryOf(values[0]);
    const now = entry && (await readEntry(entry));
    await saveSite();
    return now && !now.error ? now.value : null;
  }
  const result = await siteActions[action](...values);
  if (siteWork?.entries) siteWork.viewed = Date.now();
  await saveSite();
  return describeSite(typeof result === "string" ? result : undefined);
}

const siteChecks = {
  id: (value) => typeof value === "string" && /^[0-9a-f]{32}$/.test(value),
  tab: (value) => Number.isSafeInteger(value) && value > 0,
  document: (value) => typeof value === "string" && /^[0-9a-f-]{32,36}$/i.test(value),
  store: (value) => ["local", "session", "cookie"].includes(value),
  key: (value) => typeof value === "string" && value.length > 0 && value.length <= 256,
  // One token without spaces, the same rule as every token field in the popup.
  value: (value) =>
    typeof value === "string" &&
    value.length <= siteLimit.value &&
    /^[\x21-\x7e]+$/.test(value) &&
    !/^bearer$/i.test(value),
};
const siteMessages = {
  "site-state": [],
  "site-refind": [],
  "site-reload": [],
  "site-clear": [],
  "site-find": ["tab", "document"],
  "site-read": ["id"],
  "site-remove": ["id"],
  "site-undo": ["id"],
  "site-locate": ["store", "key"],
  "site-write": ["id", "value"],
};
siteActions["site-refind"] = () => siteActions["site-find"]();

function siteRequest(message) {
  const [action, ...values] = Array.isArray(message) ? message : [message];
  const fields = typeof action === "string" && Object.hasOwn(siteMessages, action);
  if (!fields || Array.isArray(message) !== siteMessages[action].length > 0) return false;
  return (
    values.length === siteMessages[action].length &&
    siteMessages[action].every((name, index) => siteChecks[name](values[index])) &&
    !(values[0] === "cookie" && !/^[!#$%&'*+\-.^`|~\w]+$/.test(values[1]))
  );
}

// One request at a time. The popup and the separate window can both be open.
let siteQueue = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const views = ["popup.html", "popup.html#workspace"].map((path) => chrome.runtime.getURL(path));
  if (sender.id !== chrome.runtime.id || !views.includes(sender.url) || !siteRequest(message))
    return;
  siteQueue = siteQueue.then(() => handleSite(message)).then(reply, () => reply(null));
  return true;
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  await siteReady;
  if (siteWork?.tabId === tabId) await endSite(siteWork.changes.length > 0);
});
