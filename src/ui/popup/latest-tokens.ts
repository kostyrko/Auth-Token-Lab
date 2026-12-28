import { apiAddress, apiKey, apiLabel } from "../../domain/api-address";
import { curlCommand } from "../../domain/curl";
import { ExpiryAlerts, remainingText } from "../../domain/token-alerts";
import { describeToken, inspectTime, type TokenFacts } from "../../domain/token-summary";
import { EphemeralValues } from "../../platform/browser/ephemeral-values";
import {
  type ActiveCapture,
  allowShortcut,
  autoCopyOff,
  autoCopyOn,
  type CapturedApi,
  type CapturedToken,
  type CaptureState,
  capturedCall,
  captureState,
  copyBearer,
  copyRaw,
  dropCaptured,
  forgetPrevious,
  isActive,
  missingHosts,
  pauseCapture,
  readCaptured,
  renewCaptured,
  requestHosts,
  resumeCapture,
  selectCaptured,
  shortcutOff,
  startCapture,
  stopCapture,
} from "../../platform/chrome/capture";
import type { Target } from "../../platform/chrome/gate";
import { tokenActions } from "./token-actions";
import { clockLabel, inspectionClock } from "./token-clock";
import { compareTokens } from "./token-compare";
import { btn, el, type UI } from "./ui";
import "./latest-tokens.css";

const endings = {
  closed: "The QA tab was closed, so reading stopped and its tokens were cleared.",
  left: "The tab left the QA site, so reading stopped and its tokens were cleared.",
  idle: "Reading stopped after an hour without opening this tool. Its tokens were cleared.",
};
const staleText =
  "Use this API on the site again before copying. The page reloaded or reading paused since this token was sent.";

const clockTime = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour12: false });

export function agoText(time: number, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 2) return "just now";
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`;
}
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function apiName(api: CapturedApi, state: ActiveCapture, ui: UI) {
  const renamed = ui.services.find((s) => s.key === apiKey(api) && s.renamed);
  return renamed?.name ?? apiLabel(api, state.apis);
}

/** Rebuild part of the panel, then return a keyboard user to the control they were on. */
function keepFocus(root: HTMLElement, work: () => void) {
  const active = document.activeElement;
  const inside = active instanceof HTMLElement && root.contains(active) ? active : undefined;
  work();
  if (!inside || document.activeElement === inside) return;
  const name = (node: Element) => node.getAttribute("aria-label") ?? node.textContent;
  const match = inside.isConnected
    ? inside
    : Array.from(root.querySelectorAll<HTMLElement>(inside.tagName)).find(
        (node) => name(node) === name(inside),
      );
  match?.focus({ preventScroll: true });
}

function consentDetails() {
  const details = el("details", "", "detection-help small");
  const list = el("ul", "", "plain-list");
  for (const text of [
    "Only this tab and this site, and only after you enable it.",
    "It reads the Authorization header of the app’s own API requests and keeps Bearer tokens only. Other sign-in values are discarded.",
    "Captured tokens stay in Chrome’s session memory, outside History and reports. Clipboard copies and changes you make in Storage can persist.",
    "Turning the switch off, closing the tab or exiting Chrome clears captured tokens. Reading can wait through sign-in with host access. The next capture event or interaction checks for an hour of inactivity.",
    "It doesn’t read passwords, cookies or site storage, and it never changes a request.",
    "It can’t see tokens kept in cookies, sent over WebSockets, or added by the site’s own service worker.",
  ])
    list.append(el("li", text));
  details.append(el("summary", "What this reads and keeps"), list);
  return details;
}

/** Latest Bearer token per API for the one tab the tester enabled. */
export function createLatestTokens(page: {
  target: () => Target | undefined;
  /** Rescan, so aliases and APIs on other hosts can be matched. */
  refresh: () => void;
  /** The tester asked for a reload, so the window may link to the same tab again. */
  followReload: () => void;
  /** The page is still being scanned, so there is no target yet. */
  scanning: () => boolean;
  /** The switch above the tabs shows this state in every view. */
  changed: () => void;
  standalone: boolean;
}) {
  const root = el("section", "", "card stack latest-tokens");
  root.setAttribute("aria-label", "Latest token per API");
  // Keeps captured tokens apart from the ones the tester pastes below.
  const divider = el("h2", "Tokens you paste yourself", "section-title");
  divider.hidden = true;
  const values = new EphemeralValues();
  const alerts = new ExpiryAlerts();
  const facts = new Map<string, TokenFacts>();
  let state: CaptureState | undefined;
  let ui: UI | undefined;
  let visible = false;
  let polling: Promise<void> | undefined;
  let generation = 0;
  let blockedHosts: string[] = [];
  let drawn = "";
  let detail: { key: string; node: HTMLElement; tick: () => void; dispose: () => void } | undefined;
  let paint: (() => void)[] = [];
  let recent: ReturnType<typeof recentChanges> | undefined;

  const tokenOf = (id: string | null) =>
    isActive(state) && id ? state.tokens.find((token) => token.id === id) : undefined;
  function selectedApi(active: ActiveCapture) {
    // A choice made in another view wins, if that API was sent a token here.
    const wanted = ui?.api?.key;
    const current = active.apis.find((api) => api.id === active.selected);
    if (wanted && (!current || apiKey(current) !== wanted)) {
      const match = active.apis.find((api) => api.token && apiKey(api) === wanted);
      if (match) return match;
    }
    const chosen = active.apis.find((api) => api.id === active.selected);
    if (chosen) return chosen;
    const withToken = active.apis.filter((api) => api.token);
    return withToken.length === 1 ? withToken[0] : undefined;
  }

  function closeDetail() {
    detail?.dispose();
    detail = undefined;
    values.clear();
  }

  async function accept(next: CaptureState | undefined) {
    const turn = ++generation;
    if (isActive(next)) {
      for (const token of next.tokens) {
        if (facts.has(token.id)) continue;
        const raw = await readCaptured(token);
        if (raw) facts.set(token.id, describeToken(raw));
      }
      const others = (ui?.services ?? [])
        .map((service) => service.key?.split("|")[0] ?? "")
        .filter((origin) => origin && origin !== next.origin);
      blockedHosts = others.length ? await missingHosts(others) : [];
    }
    // A newer answer, for example after Stop, must win over a slower poll.
    if (turn !== generation || !ui) return;
    const known = new Set(isActive(next) ? next.tokens.map((token) => token.id) : []);
    for (const id of facts.keys()) if (!known.has(id)) facts.delete(id);
    state = next;
    if (!ui.api) shareSelection();
    warn();
    if (visible) update();
    page.changed();
  }
  function shareSelection() {
    if (!isActive(state) || !ui) return;
    const api = selectedApi(state);
    if (api) ui.selectApi?.({ name: apiName(api, state, ui), key: apiKey(api) });
  }
  // Views share one request at a time. An answer older than the last action is dropped.
  function poll() {
    if (!ui || ui.demo) return Promise.resolve();
    polling ??= (async () => {
      const turn = generation;
      const next = await captureState();
      if (turn === generation) await accept(next);
    })().finally(() => {
      polling = undefined;
    });
    return polling;
  }

  function warn() {
    if (!isActive(state) || !ui) return alerts.clear();
    const now = Date.now() / 1000;
    const seen = new Set<string>();
    for (const api of state.apis) {
      const token = tokenOf(api.token);
      const known = token && facts.get(token.id);
      // One token can serve several APIs. Its value is warned about once.
      const key = token ? String(token.group) : "";
      if (!known || seen.has(key)) continue;
      seen.add(key);
      const { remaining } = inspectTime(known, now);
      const { crossed } = alerts.update(key, remaining, ui.alertLead, ui.finalLead);
      if (!crossed || !ui.room(1)) continue;
      ui.audit("EXPIRING", "Captured");
      ui.notify(
        `The ${apiName(api, state, ui)} token expires in ${remainingText(remaining).replace(" left", "")}`,
      );
    }
    alerts.prune([...seen]);
  }

  async function act(
    code:
      | "CAPTURE_ON"
      | "CAPTURE_OFF"
      | "CAPTURE_PAUSED"
      | "CAPTURE_RESUMED"
      | "AUTO_COPY_ON"
      | "AUTO_COPY_OFF",
    work: () => Promise<CaptureState | undefined>,
    failure: string,
  ) {
    // A full history must never keep the tester from turning reading off.
    if (!ui || (code !== "CAPTURE_OFF" && !ui.room(1))) return;
    generation++;
    const next = await work();
    if (!ui) return;
    if (!next) return ui.notify(failure);
    ui.audit(code, "Captured");
    await accept(next);
    // The switch keeps the keyboard position. A button in this card may be gone by now.
    if (document.activeElement?.getAttribute("role") !== "switch")
      root.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    return true;
  }
  async function disable() {
    const done = await act(
      "CAPTURE_OFF",
      stopCapture,
      "Couldn’t turn it off. Close the QA tab to end reading.",
    );
    if (done) ui?.notify("Token reading is off. Captured tokens were cleared.");
  }
  async function enable() {
    const target = page.target();
    if (!target || !ui) return;
    ui.notify("");
    if (
      await act(
        "CAPTURE_ON",
        () => startCapture(target),
        "Couldn’t start. Reopen the extension on your QA page and try again.",
      )
    )
      page.refresh();
  }

  function openDetail(active: ActiveCapture, api: CapturedApi) {
    const token = tokenOf(api.token);
    const known = token && facts.get(token.id);
    const renewal = active.renewal?.api === api.id ? active.renewal.result : "";
    const auto = active.auto?.api ?? "";
    const { allowed } = active.shortcut;
    const key = [api.id, api.token, api.fresh, active.status, renewal, auto, allowed].join();
    if (detail?.key === key) return detail.node;
    closeDetail();
    const node = el("div", "", "stack latest-detail token-card");
    if (!token || !known) {
      node.append(
        el(
          "p",
          api.other
            ? "This API uses a different kind of Authorization value, such as Basic. Only Bearer tokens are kept."
            : "Its requests had no Authorization header. The app may sign in with cookies, or this data may be public.",
          "small",
        ),
      );
      detail = { key, node, tick: () => {}, dispose: () => {} };
      return node;
    }
    let live = true;
    detail = { key, node, tick: () => {}, dispose: () => (live = false) };
    const uses = el("p", "", "small muted");
    const showUses = () => {
      const now = tokenOf(token.id) ?? token;
      uses.textContent = `Token #${token.ordinal} · First sent ${clockTime(token.first)} · ${plural(now.uses, "request")}`;
    };
    showUses();
    node.append(uses);
    if (renewal) node.append(renewalText(renewal));
    if (!api.fresh) node.append(el("p", staleText, "small warning"));
    else if (active.status === "paused")
      node.append(
        el("p", "Reading is paused. The app may already use a newer token.", "small warning"),
      );
    void readCaptured(token).then((raw) => {
      if (!live || !raw || !ui || !node.isConnected) return;
      const saved = values.put(raw);
      if ("error" in saved) {
        node.append(
          el("p", "This token contains characters that can’t be copied safely.", "warning"),
        );
        return;
      }
      const clock = inspectionClock(node, known, ui);
      const release = tokenActions(
        node,
        { id: saved.id, source: "Captured" },
        values,
        { ...ui, revision: 0, checkContext: () => stillLatest(api.id, token.id) },
        known,
        "site",
        staleText,
      );
      node.append(moreActions(active, api, raw));
      const before = isActive(state)
        ? state.recent
            .map(tokenOf)
            .find((item) => item && item.api === api.id && item.ordinal < token.ordinal)
        : undefined;
      if (before) {
        const result = el("div", "", "stack");
        result.setAttribute("role", "region");
        result.setAttribute("aria-label", "What changed");
        node.append(
          btn("What changed since the last token?", () => void compare(result, before, token)),
          result,
        );
      }
      if (detail?.node === node)
        detail = {
          key,
          node,
          tick: () => {
            showUses();
            clock();
          },
          dispose: () => {
            live = false;
            release();
          },
        };
    });
    return node;
  }
  function renewalText(result: "waiting" | "new" | "same") {
    const text = {
      waiting:
        "Page reloaded. Waiting for the app to call this API. If nothing happens, use the feature that needs it.",
      new: "The app got a new token. It is shown below.",
      same: "The app sent the same token again. It keeps using a saved token until that expires. To force a new one, remove the saved token in Storage, or sign out and in again.",
    }[result];
    const box = el("div", "", "stack renewal");
    const line = el("p", text, `small ${result === "new" ? "good" : "warning"}`);
    line.setAttribute("role", "status");
    box.append(line);
    if (result === "same") box.append(btn("Open Storage", () => ui?.go("Storage")));
    return box;
  }
  function moreActions(active: ActiveCapture, api: CapturedApi, raw: string) {
    const box = el("div", "", "stack");
    const renew = btn("Get a new token", async () => {
      if (!ui?.room(1)) return;
      generation++;
      page.followReload();
      ui.audit("RENEWAL", "Captured");
      const next = await renewCaptured(api);
      if (ui) await accept(next);
    });
    renew.disabled = active.status !== "on";
    renew.title = "Reloads the QA page and shows whether the app sends a new token";
    const curl = el("details");
    const copy = async (withToken: boolean) => {
      if (!ui?.room(1)) return;
      const call = await capturedCall(api);
      if (withToken && !(await stillLatest(api.id, api.token ?? ""))) return ui?.notify(staleText);
      if (!call || !ui)
        return ui?.notify("No request to copy yet. Use this API on the site first.");
      const ok = await ui.copy(curlCommand(api.origin, call, withToken ? raw : undefined)).then(
        () => true,
        () => false,
      );
      ui.audit(ok ? "COPY_OK" : "COPY_DENIED", "Captured");
      ui.notify(
        !ok
          ? "Clipboard blocked. Nothing was copied."
          : withToken
            ? "Copied cURL with the token. Keep it out of tickets and chats."
            : "Copied cURL template without a token",
      );
    };
    const body = el("div", "", "stack");
    const buttons = el("div", "", "actions");
    buttons.append(
      btn("Copy template", () => void copy(false)),
      btn("Copy with token", () => void copy(true)),
    );
    body.append(
      el(
        "p",
        "Repeats the last request to this API in a terminal. The template hides IDs and reads the token from a TOKEN variable, so you can share it. The request body and other headers aren’t included.",
        "small muted",
      ),
      buttons,
      el(
        "p",
        "Check the method first. A POST, PUT or DELETE runs for real. Your terminal keeps a history of commands.",
        "small warning",
      ),
    );
    curl.append(el("summary", "Copy as cURL"), body);
    box.append(renew, curl);
    if (active.auto?.api !== api.id) box.append(autoCopyOffer(active, api));
    return box;
  }
  const nameOf = (active: ActiveCapture, id: string) => {
    const api = active.apis.find((item) => item.id === id);
    return api && ui ? apiName(api, active, ui) : "this API";
  };
  function autoCopyOffer(active: ActiveCapture, api: CapturedApi) {
    const name = nameOf(active, api.id);
    const details = el("details");
    const body = el("div", "", "stack");
    const start = btn("Turn on automatic copy", () => void startAutoCopy(api, name));
    start.disabled = active.status === "paused";
    body.append(
      el(
        "p",
        `Each time the app sends a new token to ${name}, it goes to your clipboard, even when this window is closed. The same token sent again isn’t copied.`,
        "small",
      ),
      el(
        "p",
        "It replaces whatever you copied before. Other apps and clipboard history can read it, so use a test account.",
        "small warning",
      ),
    );
    if (active.auto)
      body.append(
        el(
          "p",
          `It works for one API at a time, so it stops for ${nameOf(active, active.auto.api)}.`,
          "small",
        ),
      );
    if (!active.shortcut.allowed)
      body.append(
        el(
          "p",
          "Chrome asks for permission to change the clipboard. This turns on the keyboard shortcut too.",
          "small muted",
        ),
      );
    body.append(start);
    details.append(el("summary", "Copy new tokens automatically"), body);
    return details;
  }
  async function startAutoCopy(api: CapturedApi, name: string) {
    if (!ui?.room(1)) return;
    // Tell the worker first. Chrome's prompt can close a popup before it gets the answer.
    const chosen = autoCopyOn(api);
    const allowed = await allowShortcut();
    await chosen;
    if (!allowed) {
      await autoCopyOff();
      return ui?.notify("Not allowed, so automatic copy stays off. The copy buttons still work.");
    }
    const done = await act(
      "AUTO_COPY_ON",
      () => autoCopyOn(api),
      "Couldn’t turn it on. Try again.",
    );
    if (done) ui?.notify(`Automatic copy is on for ${name}.`);
  }
  /** Always visible while automatic copy is on, whichever API is open. */
  function autoCopyStatus(active: ActiveCapture, auto: NonNullable<ActiveCapture["auto"]>) {
    const box = el("div", "", "stack auto-copy");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "Automatic copy");
    const text = {
      waiting: "The next new token goes to your clipboard.",
      copied: `Copied token #${auto.ordinal} at ${clockTime(auto.time)}.`,
      failed: `Couldn’t copy token #${auto.ordinal}. Your clipboard may still hold an older one. Use the copy buttons.`,
    }[auto.result];
    const line = el(
      "p",
      active.status === "paused" ? "Nothing is copied while reading is paused." : text,
      `small ${auto.result === "failed" ? "warning" : ""}`,
    );
    line.setAttribute("role", "status");
    box.append(
      el("strong", `Automatic copy is on for ${nameOf(active, auto.api)}`),
      line,
      formatField(active, "Automatic copy and the shortcut use"),
      btn(
        "Turn off automatic copy",
        () =>
          void act(
            "AUTO_COPY_OFF",
            autoCopyOff,
            "Couldn’t turn it off. Turn off token reading at the top.",
          ),
      ),
    );
    return box;
  }
  function change(work: () => Promise<CaptureState | undefined>) {
    generation++;
    void work().then(accept);
  }
  function formatField(active: ActiveCapture, label: string) {
    const field = el("label", label, "field");
    const format = el("select");
    format.setAttribute("aria-label", label);
    format.add(new Option("Token only", "raw"));
    format.add(new Option("Bearer and token", "bearer"));
    format.value = active.format;
    format.onchange = () => change(format.value === "bearer" ? copyBearer : copyRaw);
    field.append(format);
    return field;
  }
  function shortcutSettings(active: ActiveCapture) {
    const { keys, allowed } = active.shortcut;
    const details = el("details", "", "shortcut");
    const body = el("div", "", "stack");
    if (!keys)
      body.append(
        el(
          "p",
          "Chrome has no keys set for this shortcut. Type chrome://extensions/shortcuts in the address bar and choose them there.",
          "small warning",
        ),
      );
    if (allowed) {
      body.append(
        el(
          "p",
          `Press ${keys || "your keys"} in any Chrome tab to copy the latest token for the API you chose here. The toolbar icon shows ✓ when it worked. It shows ! when nothing was copied. Open the extension to see why.`,
          "small",
        ),
        formatField(active, "The shortcut copies"),
        btn("Turn off shortcut", () => change(shortcutOff)),
      );
      if (active.auto)
        body.append(
          el("p", "Turning off the shortcut turns off automatic copy too.", "small muted"),
        );
    } else
      body.append(
        el(
          "p",
          `Copy the latest token with ${keys || "one shortcut"}, without opening this window. Chrome asks for permission to change the clipboard.`,
          "small",
        ),
        btn("Turn on shortcut", () => {
          // Forget an automatic copy that Chrome refused earlier. This asks for the shortcut only.
          void autoCopyOff();
          void allowShortcut().then((allowed) => {
            ui?.notify(allowed ? "Shortcut is on." : "Not allowed. The copy buttons still work.");
            void poll();
          });
        }),
      );
    details.append(el("summary", `Copy with a keyboard shortcut${allowed ? " · On" : ""}`), body);
    return details;
  }
  async function stillLatest(apiId: string, tokenId: string) {
    const now = await captureState();
    const api = isActive(now) ? now.apis.find((item) => item.id === apiId) : undefined;
    return api?.token === tokenId && api.fresh;
  }
  async function compare(result: HTMLElement, before: CapturedToken, after: CapturedToken) {
    const [a, b] = await Promise.all([readCaptured(before), readCaptured(after)]);
    if (!result.isConnected) return;
    if (!a || !b) return ui?.notify("That token was already cleared.");
    compareTokens(result, a, b);
    result.prepend(el("h3", `Token #${before.ordinal} → #${after.ordinal}`));
    result.scrollIntoView({ block: "nearest" });
  }

  function apiRow(active: ActiveCapture, api: CapturedApi, open: boolean) {
    const context = ui as UI;
    const item = el("li", "", "latest-api");
    const token = tokenOf(api.token);
    const known = token && facts.get(token.id);
    const line = el("div", "", "row");
    const name = btn(
      apiName(api, active, context),
      () => {
        if (!isActive(state)) return;
        // Show the choice at once. The worker shares it with the other view.
        state = { ...state, selected: api.id };
        generation++;
        void selectCaptured(api);
        ui?.selectApi?.({ name: apiName(api, active, context), key: apiKey(api) });
        update();
      },
      "token-selector",
    );
    name.setAttribute("aria-expanded", String(open));
    const status = el("span", "", "small");
    line.append(name, status);
    const activity = el("p", "", "small muted");
    item.append(line);
    const address = apiAddress(api, active.apis);
    if (address !== name.textContent) item.append(el("p", address, "api-address"));
    item.append(activity);
    const shared = token
      ? active.apis.filter((other) => {
          const theirs = tokenOf(other.token);
          return other.id !== api.id && theirs?.group === token.group;
        })
      : [];
    if (shared.length)
      item.append(
        el(
          "p",
          `Same token as ${shared.map((other) => apiName(other, active, context)).join(", ")}`,
          "small muted",
        ),
      );
    paint.push(() => {
      const now = isActive(state) ? state.apis.find((other) => other.id === api.id) : undefined;
      if (!now) return;
      activity.textContent = [
        `Last request ${agoText(now.last)}`,
        plural(now.count, "request"),
        now.changes > 1 ? `token changed ${plural(now.changes - 1, "time")}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      if (!known) {
        status.textContent = "No Bearer token";
        status.className = "small muted";
        return;
      }
      if (known.kind !== "JWT") {
        status.textContent = "Expiry not readable";
        status.className = "small muted";
        return;
      }
      const time = inspectTime(known, Date.now() / 1000);
      const { label, cls } = clockLabel(time.status);
      const left = time.status === "IN_WINDOW" && time.remaining !== null;
      status.textContent = left ? remainingText(time.remaining) : label;
      status.className = `small countdown ${cls}`;
    });
    if (open) item.append(openDetail(active, api));
    return item;
  }

  function recentChanges() {
    const details = el("details");
    const summary = el("summary");
    const filter = el("select");
    filter.setAttribute("aria-label", "Filter token changes by API");
    const list = el("ul", "", "plain-list token-changes");
    const result = el("div", "", "stack");
    result.setAttribute("role", "region");
    result.setAttribute("aria-label", "Compared captured tokens");
    const clear = btn("Clear previous tokens", async () => {
      result.replaceChildren();
      generation++;
      await accept(await forgetPrevious());
      ui?.notify("Previous tokens cleared. The latest token per API stays.");
      summary.focus();
    });
    const body = el("div", "", "stack");
    body.append(
      el(
        "p",
        "One row for each time a value changed. Sending the same token again only raises its request count.",
        "small muted",
      ),
      filter,
      list,
      clear,
      result,
    );
    details.append(summary, body);
    let names = "";
    let shown = "";
    function draw() {
      if (!isActive(state) || !ui) return;
      const active = state;
      const context = ui;
      const items = active.recent.map(tokenOf).filter((token) => !!token);
      const apis = active.apis.filter((api) => items.some((token) => token.api === api.id));
      const title = (id: string) => {
        const api = active.apis.find((item) => item.id === id);
        return api ? apiName(api, active, context) : "API";
      };
      const labels = apis.map((api) => title(api.id)).join("|");
      if (labels !== names) {
        const chosen = filter.value;
        names = labels;
        filter.replaceChildren(
          new Option("All APIs", ""),
          ...apis.map((api) => new Option(title(api.id), api.id)),
        );
        filter.value = apis.some((api) => api.id === chosen) ? chosen : "";
      }
      filter.hidden = apis.length < 2;
      const current = new Set(active.apis.map((api) => api.token));
      const previous = items.filter((token) => !current.has(token.id));
      clear.disabled = !previous.length;
      details.hidden = !items.length;
      const rows = JSON.stringify([filter.value, items, labels, [...current]]);
      if (rows === shown) return;
      shown = rows;
      summary.textContent = `Recent token changes (${items.length})`;
      const content = () =>
        items
          .filter((token) => !filter.value || token.api === filter.value)
          .map((token) => {
            const row = el("li", "", "stack");
            const head = el("div", "", "row");
            const isCurrent = current.has(token.id);
            head.append(
              el("strong", `#${token.ordinal} · ${title(token.api)}`),
              el("span", isCurrent ? "Latest" : "Previous", "badge"),
            );
            row.append(
              head,
              el(
                "p",
                [
                  `First sent ${clockTime(token.first)}`,
                  plural(token.uses, "request"),
                  token.group < token.ordinal ? `same value as #${token.group}` : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
                "small muted",
              ),
            );
            if (isCurrent) return row;
            const actions = el("div", "", "actions");
            const latest = tokenOf(active.apis.find((api) => api.id === token.api)?.token ?? null);
            if (latest) {
              const check = btn("Compare with latest", () => void compare(result, token, latest));
              check.setAttribute("aria-label", `Compare #${token.ordinal} with latest`);
              actions.append(check);
            }
            const remove = btn("Remove", async () => {
              result.replaceChildren();
              generation++;
              await accept(await dropCaptured(token));
              ui?.audit("REMOVED", "Captured");
              summary.focus();
            });
            remove.setAttribute("aria-label", `Remove #${token.ordinal}`);
            actions.append(remove);
            row.append(actions);
            return row;
          });
      keepFocus(list, () => list.replaceChildren(...content()));
    }
    filter.onchange = draw;
    return { details, draw };
  }

  function drawOff(ended?: string) {
    const target = page.target();
    const heading = el("h2", "Latest token per API");
    heading.tabIndex = -1;
    root.append(heading);
    if (ended) root.append(el("p", ended, "warning"));
    root.append(
      el(
        "p",
        "See the token each API receives while you use your QA site. No pasting, and no change to the app.",
      ),
    );
    if (target) {
      const start = btn("Enable on this tab", () => void enable(), "primary");
      root.append(start);
      root.append(
        el("p", `Reads ${target.site ?? "this page"} only. Use a test account.`, "small muted"),
      );
    } else
      root.append(
        el(
          "p",
          page.standalone
            ? "To enable it, click the extension icon on your QA tab."
            : "Available on a web page once it has been scanned. Open your QA site, then click the extension icon.",
          "small muted",
        ),
      );
    root.append(consentDetails());
  }

  function drawActive(active: ActiveCapture) {
    const target = page.target();
    const header = el("div", "", "row");
    const heading = el("h2", "Latest token per API");
    heading.tabIndex = -1;
    const paused = active.status === "paused";
    header.append(heading);
    // The switch above the tabs says on or off. A badge here would look like a second switch.
    if (active.status !== "on") header.append(el("span", paused ? "Paused" : "Waiting", "badge"));
    root.append(header, el("p", `Reading ${active.host}`, "small muted latest-site"));
    if (target && target.tabId !== active.tabId)
      root.append(
        el(
          "p",
          "This is a different tab from the one you have open. To read this page instead, turn the switch at the top off and on again.",
          "small warning",
        ),
      );
    if (active.status === "away")
      root.append(
        el(
          "p",
          "The tab is on another site, such as a sign-in page. Reading continues when it returns.",
          "small warning",
        ),
      );
    if (!active.apis.length)
      root.append(
        el(
          "p",
          paused
            ? "Choose Resume to read new requests."
            : "Waiting for a request. Use your QA site or reload it. Reading continues if this popup closes, and the toolbar icon shows ON.",
        ),
      );
    if (active.auto) root.append(autoCopyStatus(active, active.auto));
    const chosen = selectedApi(active);
    if (active.apis.some((api) => api.token) && !chosen)
      root.append(el("p", "Choose an API to copy or inspect its token.", "small muted"));
    const list = el("ul", "", "plain-list");
    list.setAttribute("aria-label", "APIs with their latest token");
    // APIs with a token first, then the order in which they appeared.
    const order = [...active.apis].sort(
      (a, b) => Number(!a.token) - Number(!b.token) || a.ordinal - b.ordinal,
    );
    if (chosen === undefined || detail?.key.split(",")[0] !== chosen.id) closeDetail();
    list.append(...order.map((api) => apiRow(active, api, api === chosen)));
    if (order.length) root.append(list);
    if (active.limited)
      root.append(
        el(
          "p",
          "Only the first 20 APIs are listed. Turn token reading off and on to start over.",
          "small warning",
        ),
      );
    if (blockedHosts.length) {
      const hosts = blockedHosts.map((origin) => new URL(origin).host);
      const box = el("div", "", "stack latest-hosts");
      box.append(
        el(
          "p",
          `This page also calls ${hosts.join(", ")}. Chrome needs your permission before tokens sent there can be read. Turn off token reading and finish any cookie work to release host access.`,
          "small",
        ),
        btn("Allow these API hosts", () => {
          void requestHosts([active.origin, ...blockedHosts]).then((allowed) => {
            ui?.notify(
              allowed
                ? "Allowed. Use the site again to see tokens for those APIs."
                : "Not allowed. Tokens for the QA site itself still work.",
            );
            void poll();
          });
        }),
      );
      root.append(box);
    }
    recent ??= recentChanges();
    recent.draw();
    const actions = el("div", "", "actions");
    actions.append(
      paused
        ? btn(
            "Resume reading",
            () => void act("CAPTURE_RESUMED", resumeCapture, "Couldn’t resume. Enable it again."),
          )
        : btn(
            "Pause reading",
            () =>
              void act(
                "CAPTURE_PAUSED",
                pauseCapture,
                "Couldn’t pause. Turn off token reading at the top.",
              ),
          ),
    );
    root.append(recent.details, shortcutSettings(active), actions, consentDetails());
  }

  function signature() {
    const base = [page.target()?.tabId, page.target()?.site, blockedHosts];
    if (!isActive(state)) return JSON.stringify([state, base]);
    return JSON.stringify([
      base,
      state.status,
      state.tabId,
      state.selected,
      state.limited,
      state.recent,
      state.format,
      state.shortcut,
      state.auto,
      state.renewal,
      state.apis.map(({ id, token, fresh, other }) => [id, token, fresh, other]),
      ui?.services.map(({ name, key }) => [name, key]),
    ]);
  }

  function update() {
    if (!ui || ui.demo) return;
    root.hidden = divider.hidden = !state;
    if (!state) return;
    const next = signature();
    if (next !== drawn) {
      drawn = next;
      keepFocus(root, () => {
        const keysOpen = !!root.querySelector<HTMLDetailsElement>(".shortcut")?.open;
        const help = !!root.querySelector<HTMLDetailsElement>(":scope > .detection-help")?.open;
        paint = [];
        if (!isActive(state)) {
          closeDetail();
          recent = undefined;
        }
        root.replaceChildren();
        if (isActive(state)) drawActive(state);
        else drawOff(state?.status === "ended" ? endings[state.reason] : undefined);
        const details = root.querySelector<HTMLDetailsElement>(":scope > .detection-help");
        if (details) details.open = help;
        const keys = root.querySelector<HTMLDetailsElement>(".shortcut");
        if (keys) keys.open = keysOpen;
      });
    }
    for (const draw of paint) draw();
    detail?.tick();
    if (isActive(state)) recent?.draw();
  }

  function leave() {
    visible = false;
    drawn = "";
    closeDetail();
    recent = undefined;
    root.replaceChildren();
  }

  return {
    divider,
    render(parent: HTMLElement, context: UI) {
      ui = context;
      divider.hidden = context.demo || !state;
      if (context.demo) return;
      visible = true;
      parent.append(root);
      update();
      void poll();
    },
    /** Keep polling in other views, so expiry warnings and the selected API stay current. */
    start(context: UI) {
      ui = context;
      void poll();
    },
    tick() {
      if (!ui) return;
      if (visible) {
        for (const draw of paint) draw();
        detail?.tick();
      }
      warn();
      void poll();
    },
    leave,
    clear() {
      leave();
      generation++;
      facts.clear();
      alerts.clear();
      state = undefined;
      ui = undefined;
    },
    stop: () => void stopCapture(),
    /** What the switch above the tabs shows. */
    power() {
      if (isActive(state))
        return {
          on: true,
          ready: true,
          label: { on: "On", paused: "Paused", away: "Waiting" }[state.status],
          // The header already names the open site. Name the other one if that is being read.
          detail: `${page.target()?.site === state.host ? "" : `${state.host} · `}Turning this off clears captured tokens.`,
        };
      const target = page.target();
      return {
        on: false,
        ready: !!state && !!target,
        label: "Off",
        detail:
          state && target
            ? "Turn on to read the tokens this tab sends."
            : page.scanning()
              ? "Checking this page…"
              : "To turn this on, open your QA site and click the extension icon there.",
      };
    },
    toggle: () => (isActive(state) ? disable() : enable()),
    /** Token metadata only. QA site checks use it to say "same token" or "new token". */
    async evidence(key: string | undefined, since: number) {
      if (!key || !isActive(state)) return;
      await accept(await captureState());
      if (!isActive(state) || state.status !== "on") return;
      const api = state.apis.find((item) => apiKey(item) === key && item.last >= since);
      const token = api && tokenOf(api.token);
      if (!token || token.last < since) return;
      const known = facts.get(token.id);
      const exp = known?.dates.exp;
      // Judge the moment it was sent, not the moment the tester looks.
      return { group: token.group, expired: exp !== undefined && token.last / 1000 >= exp };
    },
    sync: poll,
    nameOf(id: string) {
      const api = isActive(state) ? state.apis.find((item) => item.id === id) : undefined;
      return api && ui && isActive(state) ? apiName(api, state, ui) : "";
    },
    /** APIs whose latest token can be reused. The value is read only when it is chosen. */
    sent() {
      if (!isActive(state) || !ui) return [];
      const active = state;
      const context = ui;
      return active.apis.flatMap((api) => {
        const token = tokenOf(api.token);
        return token && facts.has(token.id)
          ? [{ id: api.id, name: apiName(api, active, context), read: () => readCaptured(token) }]
          : [];
      });
    },
  };
}
