import {
  type CookieFixture,
  expiryOffset,
  type StorageFixture,
  storageFixtures,
  stores,
} from "../../domain/storage-fixtures";
import { utc } from "./token-claims";
import { btn, el, type Panel, type UI } from "./ui";
import "./storage.css";

type StorageUI = Pick<UI, "demo" | "switchMode" | "meta">;

function scope(row: StorageFixture) {
  if (row.store === "Cookies") return row.session ? "Browser session" : "Persistent cookie";
  return row.store === "Local" ? "Origin" : "Tab and origin";
}

function compareExpiry(cookie: CookieFixture, jwt: number | undefined) {
  const card = el("section", "", "card stack");
  card.append(
    el(
      "strong",
      jwt === undefined
        ? `Demo session ${cookie.linkId} unavailable`
        : `Linked session ${cookie.linkId}`,
    ),
    el("span", `JWT expiry · ${utc(jwt)}`, "small"),
  );
  const summary = el("p");
  summary.setAttribute("role", "status");
  const omit = el("input");
  omit.type = "checkbox";
  function compare() {
    const delta = expiryOffset(omit.checked ? undefined : cookie.expiry, jwt);
    if (delta === null) summary.textContent = "Comparison inconclusive · Missing expiry";
    else if (delta === 0) summary.textContent = "Same expiry · 0 s";
    else {
      const earlier = delta < 0;
      const minutes = delta % 60 === 0 ? `${Math.abs(delta) / 60} min ` : "";
      summary.textContent = `Cookie expires ${minutes}${earlier ? "earlier" : "later"} · ${earlier ? "−" : "+"}${Math.abs(delta)} s`;
    }
  }
  compare();
  card.append(summary);
  if (cookie.expiry !== undefined && jwt !== undefined) {
    const label = el("label", "", "row small");
    label.append(omit, "Compare without the cookie date");
    omit.addEventListener("change", compare);
    card.append(label);
  }
  return card;
}

function details(row: StorageFixture, ui: StorageUI, back: () => void) {
  const card = el("section", "", "card stack");
  const close = btn("Back to list", back);
  const fields = el("dl", "", "storage-fields");
  function add(name: string, text: string) {
    fields.append(el("dt", name), el("dd", text));
  }
  card.append(close, el("h3", row.fixtureKey), fields);
  add("Store", row.store);
  add("Scope", scope(row));
  add("Domain", row.siteAlias);
  if (row.store === "Cookies") {
    add("Path", row.pathId);
    add("Partition", row.partitionAlias);
    add(
      "Expires",
      row.session ? "End of session" : row.expiry === undefined ? "Unknown" : utc(row.expiry),
    );
    add("Secure", row.secure ? "Yes" : "No");
    add("HttpOnly", row.httpOnly ? "Yes" : "No");
    add("SameSite", row.sameSite);
    if (row.linkId && ui.demo) {
      const linked = ui
        .meta()
        .summaries.find((item) => item.id === row.linkId && item.kind === "Demo");
      card.append(compareExpiry(row, linked?.exp));
    }
  }
  return card;
}

export function createStorage() {
  let openedAt: number | undefined;
  return {
    render(root: HTMLElement, ui: StorageUI) {
      const view = el("section", "", ui.demo ? "stack" : "card stack");
      view.append(el("strong", "Demo data only"));
      root.append(view);
      if (!ui.demo) {
        view.append(
          el(
            "p",
            "Explore sample cookies, local storage and session storage. You can compare a cookie’s expiry with its linked token.",
          ),
          el(
            "p",
            "Demo uses example data. On a QA page, the separate missing-entry check can remove a local or session storage key after you confirm.",
            "small muted",
          ),
        );
        if (ui.switchMode) {
          const warning = el(
            "p",
            "If you confirm, this popup will clear its current tokens, assignments and history.",
            "storage-warning",
          );
          warning.id = "storage-switch-warning";
          const activate = btn("Switch to Demo", () => ui.switchMode?.(), "primary");
          activate.setAttribute("aria-describedby", warning.id);
          view.append(warning, activate);
        }
        return;
      }
      view.append(
        el(
          "p",
          "Open a sample key to see where it applies. For cookies, you can also check expiry.",
          "small muted",
        ),
      );

      openedAt ??= Math.floor(Date.now() / 1000);
      const rows = storageFixtures(ui.meta(), openedAt);
      const bar = el("div", "", "storage-tabs");
      bar.setAttribute("role", "tablist");
      bar.setAttribute("aria-label", "Storage type");
      const panel = el("div", "", "stack");
      panel.id = "storage-panel";
      panel.setAttribute("role", "tabpanel");
      view.append(bar, panel);
      const tabs = stores.map((store, index) => {
        const tab = btn(store, () => show(index));
        tab.id = `store-${store}`;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", panel.id);
        tab.addEventListener("keydown", (event) => {
          const last = stores.length - 1;
          const positions: Record<string, number> = {
            ArrowRight: index === last ? 0 : index + 1,
            ArrowLeft: index === 0 ? last : index - 1,
            Home: 0,
            End: last,
          };
          const next = positions[event.key];
          if (next === undefined) return;
          event.preventDefault();
          show(next);
          tabs[next]?.focus();
        });
        bar.append(tab);
        return tab;
      });

      function show(index: number) {
        tabs.forEach((tab, i) => {
          tab.setAttribute("aria-selected", String(i === index));
          tab.tabIndex = i === index ? 0 : -1;
        });
        panel.setAttribute("aria-labelledby", `store-${stores[index]}`);
        const search = el("input");
        search.type = "search";
        search.autocomplete = "off";
        search.spellcheck = false;
        search.placeholder = "Filter by key";
        search.setAttribute("aria-label", "Filter by key");
        const list = el("div", "", "stack");
        const filter = () => {
          const query = search.value.trim().toLowerCase();
          list.replaceChildren();
          for (const row of rows) {
            if (row.store !== stores[index] || !row.fixtureKey.includes(query)) continue;
            const item = btn(
              "",
              () => {
                const back = () => {
                  panel.replaceChildren(search, list);
                  item.focus();
                };
                const detail = details(row, ui, back);
                panel.replaceChildren(detail);
                detail.querySelector("button")?.focus();
              },
              "storage-item",
            );
            item.append(el("strong", row.fixtureKey), " ");
            if (row.store === "Cookies") item.append(el("code", row.pathId, "badge"), " ");
            item.append(el("span", scope(row), "small muted"));
            list.append(item);
          }
          if (!list.childElementCount) list.append(el("p", "No matching keys", "muted"));
        };
        search.addEventListener("input", filter);
        filter();
        panel.replaceChildren(search, list);
      }
      show(0);
    },
    clear() {
      openedAt = undefined;
    },
  } satisfies Panel;
}
