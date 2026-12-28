import { breakToken } from "../../domain/curl";
import { describeToken, inspectTime } from "../../domain/token-summary";
import { EphemeralValues } from "../../platform/browser/ephemeral-values";
import type { Target } from "../../platform/chrome/gate";
import {
  allowCookies,
  clearSite,
  findTokens,
  locateEntry,
  type OpenSite,
  readEntry,
  refindTokens,
  reloadSite,
  removeEntry,
  type SiteChange,
  type SiteEntry,
  type SiteResult,
  type SiteState,
  type SiteStore,
  siteState,
  undoChange,
  writeEntry,
} from "../../platform/chrome/site-tokens";
import type { createLatestTokens } from "./latest-tokens";
import { tokenActions } from "./token-actions";
import { utc } from "./token-claims";
import { clockLabel, inspectionClock } from "./token-clock";
import { compareTokens } from "./token-compare";
import { inputMessages, testTokenInput } from "./token-editor";
import { btn, el, type UI } from "./ui";

const storeNames: Record<SiteStore, string> = {
  local: "Local storage",
  session: "Session storage",
  cookie: "Cookie",
  indexeddb: "IndexedDB",
};
const reach: Record<SiteStore, string> = {
  local: "Every open tab of this site uses this value.",
  session: "Only this tab uses this value.",
  cookie: "Every open tab of this site uses this cookie, and the browser sends it to the server.",
  indexeddb: "This entry can only be read here.",
};
const problems: Partial<Record<SiteResult, string>> = {
  changed: "The app changed this entry in the meantime. Nothing was changed. Check it again.",
  away: "Couldn’t reach the QA site. Open it in the same tab, click the extension icon and try again.",
  failed: "The site or browser refused this value. Check the entry before you continue.",
  full: "Undo one of your ten changes before making another.",
};
const changeNames: Record<SiteChange["kind"], string> = {
  added: "Added",
  removed: "Removed",
  replaced: "Replaced",
};
const label = ({ key, path }: Pick<SiteEntry, "key" | "path">) => [key, ...path].join(" › ");

function explain() {
  const details = el("details", "", "detection-help small");
  const list = el("ul", "", "plain-list");
  for (const text of [
    "Finding tokens changes nothing. It looks for JWTs, and for values saved under names such as token, auth or session.",
    "Only this tab and this site. Cookies need Chrome’s permission, because the server may hide them from the page.",
    "The extension keeps results and undo data in Chrome’s session memory. Confirmed edits change the site’s own storage or cookies and can persist. The site may send the new value to its servers.",
    "A change can sign you out. Use Undo before Finish, Clear session or closing the tab. Undo expires after an hour of inactivity or if the app changes the entry.",
    "Tokens in IndexedDB, where Firebase and similar sign-in libraries keep them, can be read and copied here but not changed. Large databases are read in part.",
    "It can’t see tokens in the page’s own memory. Partitioned cookies need Chrome 119 or later.",
  ])
    list.append(el("li", text));
  details.append(el("summary", "What this reads and changes"), list);
  return details;
}

/** Tokens saved by the QA site: find, inspect, replace, remove and undo. */
export function createSiteTokens(page: {
  target: () => Target | undefined;
  latest: Pick<ReturnType<typeof createLatestTokens>, "sent" | "nameOf" | "sync">;
  /** The tester asked for a reload, so the window may link to the same tab again. */
  followReload: () => void;
}) {
  const root = el("section", "", "card stack site-tokens");
  root.setAttribute("aria-label", "Tokens saved by this site");
  const values = new EphemeralValues();
  let ui: UI | undefined;
  let state: SiteState | undefined;
  let open: string | undefined;
  let turn = 0;
  let clock: (() => void) | undefined;
  let release: (() => void) | undefined;

  function closeDetail() {
    release?.();
    release = clock = undefined;
    values.clear();
  }
  const isOpen = (value: SiteState | undefined): value is OpenSite => value?.status === "on";

  /** Run one worker request, then draw what the site looks like now. */
  async function act(work: () => Promise<SiteState | undefined>, focus = "h2") {
    const mine = ++turn;
    root.setAttribute("aria-busy", "true");
    const next = await work();
    if (mine !== turn || !ui) return;
    root.removeAttribute("aria-busy");
    if (!next) {
      ui.notify("The extension was updated or reloaded. Open it again.");
      return;
    }
    state = next;
    const result = isOpen(next) ? next.result : undefined;
    if (result === "located" && isOpen(next)) open = next.entries[0]?.id;
    draw();
    const problem = result && problems[result];
    if (problem) ui.notify(problem);
    root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
    return result ?? "done";
  }

  function drawOff(closed?: string) {
    const target = page.target();
    const heading = el("h2", "Tokens saved by this site");
    heading.tabIndex = -1;
    root.append(heading);
    if (closed)
      root.append(
        el(
          "p",
          `The ${closed} tab was closed with changes in place. Sign out and in again there to reset local storage and cookies.`,
          "warning",
        ),
      );
    root.append(
      el(
        "p",
        "See which tokens your QA site keeps in the browser. Then replace or remove one to test how the app reacts.",
      ),
    );
    if (target)
      root.append(
        btn("Find tokens", () => void act(() => findTokens(target)), "primary"),
        el("p", `Reads ${target.site ?? "this page"} only. Nothing changes.`, "small muted"),
      );
    else
      root.append(
        el("p", "Open your QA site and click the extension icon there first.", "small muted"),
      );
    root.append(explain());
  }

  function changesView(site: OpenSite) {
    const section = el("section", "", "stack site-changes");
    section.setAttribute("aria-label", "Your changes");
    section.append(el("h3", "Your changes"));
    const list = el("ul", "", "plain-list");
    for (const change of site.changes) {
      const row = el("li", "", "row");
      const undo = btn("Undo", async () => {
        const result = await act(() => undoChange(change));
        if (result !== "done") return;
        ui?.audit("SITE_RESTORED", "Site");
        ui?.notify("Restored the previous value. Reload the page so the app reads it.");
      });
      undo.setAttribute("aria-label", `Undo the change to ${change.key}`);
      row.append(
        el("span", `${changeNames[change.kind]} · ${storeNames[change.store]} · ${change.key}`),
        undo,
      );
      list.append(row);
    }
    section.append(
      list,
      btn("Reload the QA page", async () => {
        page.followReload();
        const next = await reloadSite();
        if (isOpen(next) && next.result === "done")
          ui?.notify("Reloading. Repeat your action and watch how the app reacts.");
        else ui?.notify(problems.away ?? "");
      }),
      el("p", "Most apps read a saved token only when the page loads.", "small muted"),
    );
    return section;
  }

  /** Choose the new value, review the effect, then confirm. Nothing changes before that. */
  function changeForm(site: OpenSite, entry: SiteEntry, current: string | undefined) {
    const details = el("details", "", "site-change");
    const body = el("div", "", "stack");
    const field = el("label", "New value", "field");
    const choice = el("select");
    choice.setAttribute("aria-label", "New value");
    const sent = page.latest.sent().filter((item) => !entry.apis.includes(item.id));
    choice.add(new Option("Paste a token", "paste"));
    for (const api of sent) choice.add(new Option(`Latest token sent to ${api.name}`, api.id));
    if (current) {
      choice.add(new Option("The same token with a broken signature", "broken"));
      choice.add(
        new Option(entry.path.length ? "Remove this field" : "Remove this entry", "remove"),
      );
    }
    field.append(choice);
    const error = el("p", "", "danger small");
    error.setAttribute("role", "alert");
    const input = testTokenInput(() => {
      error.textContent = inputMessages.INVALID_CHARACTERS;
    });
    const paste = el("label", "Test token", "field");
    paste.append(input);
    const hint = el("p", "", "small muted");
    function explainChoice() {
      paste.hidden = choice.value !== "paste";
      error.textContent = "";
      hint.textContent =
        choice.value === "broken"
          ? "The token is still there but no longer valid. A server that checks it must refuse it."
          : choice.value === "remove"
            ? "Tests how the app behaves when its saved token is gone."
            : "Use a token issued for a test account on this site.";
    }
    choice.onchange = explainChoice;
    explainChoice();
    const review = btn(
      "Review change",
      async () => {
        let next: string | undefined;
        if (choice.value === "paste") {
          const drafts = new EphemeralValues();
          const saved = drafts.put(input.value);
          if ("error" in saved) {
            error.textContent = inputMessages[saved.error];
            input.focus();
            return;
          }
          next = drafts.revealForView(saved.id);
        } else if (choice.value === "broken") next = current && breakToken(current);
        else if (choice.value !== "remove")
          next = await sent.find((item) => item.id === choice.value)?.read();
        input.value = "";
        if (choice.value !== "remove" && !next) {
          error.textContent = "That token is no longer available. Choose another value.";
          return;
        }
        if (next && next === current) {
          error.textContent = "The site already uses this token. Choose another value.";
          return;
        }
        confirmChange(body, site, entry, current, next, form);
      },
      "primary",
    );
    const form = [field, paste, hint, error, review];
    body.append(...form);
    details.append(el("summary", entry.present ? "Replace or remove" : "Create this entry"), body);
    details.open = !entry.present;
    return details;
  }

  function confirmChange(
    body: HTMLElement,
    site: OpenSite,
    entry: SiteEntry,
    current: string | undefined,
    next: string | undefined,
    form: HTMLElement[],
  ) {
    const heading = el(
      "h3",
      next === undefined ? "Remove it?" : current ? "Replace it?" : "Create it?",
    );
    heading.tabIndex = -1;
    const comparison = el("div", "", "stack");
    comparison.setAttribute("role", "region");
    comparison.setAttribute("aria-label", "What will change");
    if (next && current && [next, current].every((raw) => describeToken(raw).kind === "JWT"))
      compareTokens(comparison, current, next);
    const cancel = btn("Cancel", () => {
      body.replaceChildren(...form);
      form.find((node) => node instanceof HTMLButtonElement)?.focus();
    });
    const confirm = btn(
      next === undefined ? "Remove token" : current ? "Replace token" : "Create entry",
      async () => {
        if (!ui?.room(1) || confirm.disabled) return;
        confirm.disabled = cancel.disabled = true;
        const result = await act(
          () =>
            next === undefined ? removeEntry(entry) : writeEntry({ id: entry.id, value: next }),
          ".site-changes button:last-of-type",
        );
        if (result !== "done") return;
        ui.audit("SITE_CHANGED", "Site");
        ui.notify("Changed. Reload the QA page so the app uses it.");
      },
      "danger",
    );
    const actions = el("div", "", "actions");
    actions.append(cancel, confirm);
    body.replaceChildren(
      heading,
      el("p", `${site.host} · ${storeNames[entry.store]} · ${label(entry)}`),
      comparison,
      el("p", `${reach[entry.store]} The app may sign you out.`, "warning small"),
      el("p", "You can undo this here until the app changes the same entry.", "small muted"),
      actions,
    );
    heading.focus();
  }

  function detailView(site: OpenSite, entry: SiteEntry) {
    const node = el("div", "", "stack latest-detail token-card");
    const context = ui as UI;
    void readEntry(entry).then((raw) => {
      if (!node.isConnected || open !== entry.id) return;
      const saved = raw === undefined ? undefined : values.put(raw);
      const token = saved && "id" in saved ? values.revealForView(saved.id) : undefined;
      if (!entry.present && raw === undefined)
        node.append(el("p", "This entry isn’t there now.", "small"));
      else if (raw === undefined) node.append(el("p", problems.away ?? "", "small warning"));
      if (saved && "id" in saved) {
        const facts = values.describe(saved.id);
        clock = inspectionClock(node, facts, context);
        release = tokenActions(
          node,
          { id: saved.id, source: "Site" },
          values,
          { ...context, revision: 0, checkContext: async () => (await readEntry(entry)) === raw },
          facts,
          "site",
          "The app changed this entry. Choose Find again.",
        );
      } else if (raw !== undefined)
        node.append(el("p", "This value isn’t a single token, so it can’t be shown.", "small"));
      if (entry.cookie) {
        const { domain, path, httpOnly, secure, expires, partitioned } = entry.cookie;
        node.append(
          el(
            "p",
            [
              `${domain}${path}`,
              httpOnly ? "HttpOnly, hidden from page scripts" : "Readable by page scripts",
              secure ? "HTTPS only" : "Also sent without HTTPS",
              expires === null
                ? "Ends when the browser closes"
                : `Cookie expires ${utc(Math.floor(expires))}`,
              partitioned ? "Partitioned, for this site as the page you open" : "",
            ]
              .filter(Boolean)
              .join(" · "),
            "small muted",
          ),
        );
      }
      if (entry.store === "indexeddb")
        node.append(
          el(
            "p",
            "Read only. To test how the app reacts without it, sign out or clear the site’s data in Chrome.",
            "small muted",
          ),
        );
      else node.append(changeForm(site, entry, token));
    });
    return node;
  }

  function entryRow(site: OpenSite, entry: SiteEntry) {
    const item = el("li", "", "latest-api");
    const line = el("div", "", "row");
    const name = btn(
      label(entry),
      () => {
        open = open === entry.id ? undefined : entry.id;
        draw();
        root.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus({ preventScroll: true });
      },
      "token-selector",
    );
    name.setAttribute("aria-expanded", String(open === entry.id));
    const status = el("span", "", "small countdown");
    line.append(name, status);
    const used = entry.apis.map(page.latest.nameOf).filter(Boolean);
    item.append(
      line,
      el(
        "p",
        [storeNames[entry.store], used.length ? `Sent to ${used.join(", ")}` : ""]
          .filter(Boolean)
          .join(" · "),
        "small muted",
      ),
    );
    if (open === entry.id) item.append(detailView(site, entry));
    else
      void readEntry(entry).then((raw) => {
        if (!raw || !status.isConnected) return;
        const facts = describeToken(raw.replace(/^bearer +/i, ""));
        if (facts.kind !== "JWT") return;
        const { label, cls } = clockLabel(inspectTime(facts, Date.now() / 1000).status);
        status.textContent = label;
        status.className = `small countdown ${cls}`;
      });
    return item;
  }

  function addForm(site: OpenSite) {
    const details = el("details");
    const store = el("select");
    store.setAttribute("aria-label", "Where to look");
    store.add(new Option("Local storage", "local"));
    store.add(new Option("Session storage", "session"));
    if (site.cookies) store.add(new Option("Cookie", "cookie"));
    const field = el("label", "Entry name", "field");
    const key = el("input");
    key.autocomplete = "off";
    key.spellcheck = false;
    key.autocapitalize = "off";
    key.maxLength = 256;
    key.placeholder = "Exact name from your QA team";
    field.append(key);
    const look = btn("Open entry", () => {
      if (!key.value) return key.focus();
      void act(
        () => locateEntry({ store: store.value as SiteStore, key: key.value }),
        '[aria-expanded="true"]',
      );
    });
    key.onkeydown = (event) => {
      if (event.key === "Enter" && !event.isComposing) look.click();
    };
    const body = el("div", "", "stack");
    body.append(
      el("p", "Use this for an entry that isn’t listed, or to add a token.", "small muted"),
      store,
      field,
      look,
    );
    details.append(el("summary", "Open or add an entry by name"), body);
    return details;
  }

  function drawOpen(site: OpenSite) {
    const heading = el("h2", "Tokens saved by this site");
    heading.tabIndex = -1;
    root.append(heading, el("p", site.host, "small muted latest-site"));
    if (site.changes.length) root.append(changesView(site));
    const list = el("ul", "", "plain-list");
    list.setAttribute("aria-label", "Entries that look like tokens");
    list.append(...site.entries.map((entry) => entryRow(site, entry)));
    if (site.entries.length) root.append(list);
    else
      root.append(
        el(
          "p",
          "No tokens found. Sign in to the QA site first. The app may also keep its token in a cookie or only in the page’s memory.",
        ),
      );
    if (site.limited)
      root.append(
        el(
          "p",
          "Some entries may be missing. The list shows up to 40, and large databases are read in part.",
          "small warning",
        ),
      );
    if (!site.cookies) {
      const box = el("div", "", "stack latest-hosts");
      box.append(
        el(
          "p",
          "Cookies aren’t included yet. Chrome will ask for permission to read this site’s cookies. It is removed when you choose Finish.",
          "small",
        ),
        btn("Include cookies", () => {
          void allowCookies(site.origin).then((allowed) => {
            if (allowed) void act(refindTokens);
            else ui?.notify("Not allowed. Browser storage still works.");
          });
        }),
      );
      root.append(box);
    }
    const actions = el("div", "", "actions");
    actions.append(
      btn("Find again", () => void act(refindTokens)),
      btn("Finish", async () => {
        const kept = site.changes.length;
        await act(clearSite);
        if (kept) ui?.notify("Finished. Your changes stay on the site and can’t be undone here.");
      }),
    );
    root.append(addForm(site), actions, explain());
  }

  function draw() {
    closeDetail();
    root.replaceChildren();
    if (isOpen(state)) {
      if (!state.entries.some((entry) => entry.id === open)) open = undefined;
      drawOpen(state);
    } else drawOff(state?.status === "closed" ? state.host : undefined);
  }

  return {
    render(parent: HTMLElement, context: UI) {
      ui = context;
      parent.append(root);
      const mine = ++turn;
      // Without a worker, for example in a standalone preview, the card stays hidden.
      root.hidden = !state;
      draw();
      void Promise.all([siteState(), page.latest.sync()]).then(([next]) => {
        if (mine !== turn || !ui) return;
        state = next;
        root.hidden = !next;
        draw();
      });
    },
    tick: () => clock?.(),
    leave() {
      turn++;
      open = undefined;
      closeDetail();
      root.replaceChildren();
    },
    /** Drop what this window shows. The worker keeps the undo values until Finish. */
    clear() {
      turn++;
      open = state = ui = undefined;
      closeDetail();
      root.replaceChildren();
    },
    stop: () => void clearSite(),
    active: () => isOpen(state),
  };
}
