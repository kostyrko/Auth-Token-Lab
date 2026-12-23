import { EphemeralValues } from "../../platform/browser/ephemeral-values";
import { tokenActions } from "./token-actions";
import { description, utc } from "./token-claims";
import { inspectionClock } from "./token-clock";
import { compareTokens } from "./token-compare";
import { btn, el, type UI } from "./ui";

type Entry = {
  id: string;
  apiId: string;
  ordinal: number;
  saved: number;
  /** Compared with the save before it for the same API. */
  change: "first" | "changed" | "repeated";
};

const changeText = {
  first: "first save",
  changed: "value changed",
  repeated: "same value saved again",
};

// Separate from assignments. Only Test this tab calls remember after a successful save.
export function createRecentTokens() {
  const values = new EphemeralValues();
  const entries: Entry[] = [];
  let enabled = false;
  let ordinal = 0;
  let filter = "";
  let dispose: (() => void) | undefined;
  let updateClock: (() => void) | undefined;

  function leave() {
    dispose?.();
    dispose = undefined;
  }
  function forget() {
    values.clear();
    entries.length = 0;
    ordinal = 0;
    filter = "";
    enabled = false;
  }
  function remember(raw: string, apiId: string) {
    if (!enabled || !apiId) return;
    const saved = values.put(raw);
    if ("error" in saved) return;
    leave();
    const last = entries.find((entry) => entry.apiId === apiId);
    const same = last && values.revealForView(last.id) === values.revealForView(saved.id);
    entries.unshift({
      id: saved.id,
      apiId,
      ordinal: ++ordinal,
      saved: Math.floor(Date.now() / 1000),
      change: !last ? "first" : same ? "repeated" : "changed",
    });
    if (entries.length > 10) {
      const oldest = entries.pop();
      if (oldest) values.drop(oldest.id);
    }
  }
  function prune(allowedIds: string[]) {
    for (const entry of entries.slice()) {
      if (allowedIds.includes(entry.apiId)) continue;
      leave();
      values.drop(entry.id);
      entries.splice(entries.indexOf(entry), 1);
    }
  }

  function render(root: HTMLElement, ui: UI) {
    leave();
    if (ui.demo || ui.assignmentBlock?.()) return;
    prune(ui.services.map((service) => service.id));
    const revision = ui.revision;
    const section = el("section", "", "stack");
    section.setAttribute("aria-label", "Recent test tokens");
    const label = el("label");
    const toggle = el("input");
    toggle.type = "checkbox";
    toggle.checked = enabled;
    label.append(toggle, " Keep my last 10 test tokens");
    section.append(
      label,
      el(
        "p",
        "Keeps future saves here in memory. Turning this off or closing the window clears the list.",
        "small muted",
      ),
    );
    root.append(section);

    const empty = el("small", "Save a test token here to see it in this list.");
    empty.hidden = !enabled || !!entries.length;
    section.append(empty);
    const details = el("details");
    const preview = el("div", "", "stack");
    let cleanup: (() => void) | undefined;
    let attempt = 0;
    function reset() {
      attempt++;
      updateClock = undefined;
      cleanup?.();
      cleanup = undefined;
      preview.replaceChildren();
    }
    dispose = () => {
      reset();
      section.remove();
    };
    function disable() {
      if (!section.isConnected) return;
      reset();
      forget();
      details.remove();
      empty.hidden = true;
      toggle.checked = false;
      toggle.focus();
      ui.notify("Recent tokens cleared. Current assignments are unchanged.");
    }
    toggle.onchange = () => {
      if (!section.isConnected) return;
      if (!toggle.checked) return disable();
      enabled = true;
      empty.hidden = false;
      ui.notify("");
    };
    if (!entries.length) return;

    const list = el("div", "", "stack");
    const field = el("label", "Recent token", "field");
    const picker = el("select");
    picker.setAttribute("aria-label", "Recent token");
    picker.add(new Option("Choose a saved token", ""));
    function apiName(entry: Entry) {
      const api = ui.services.find((candidate) => candidate.id === entry.apiId);
      if (!api) return;
      const duplicate = ui.services.some((other) => other.id !== api.id && other.name === api.name);
      return duplicate ? `${api.name} (#${ui.services.indexOf(api) + 1})` : api.name;
    }
    const newest = (apiId: string) => entries.find((entry) => entry.apiId === apiId);
    function fill() {
      picker.replaceChildren(new Option("Choose a saved token", ""));
      for (const entry of entries) {
        const api = apiName(entry);
        if (!api || (filter && filter !== entry.apiId)) continue;
        const place = newest(entry.apiId) === entry ? "latest save, " : "";
        picker.add(
          new Option(
            `#${entry.ordinal} · ${api} · ${utc(entry.saved)} · ${place}${changeText[entry.change]}`,
            entry.id,
          ),
        );
      }
    }
    const apis = ui.services.filter((api) => entries.some((entry) => entry.apiId === api.id));
    if (!apis.some((api) => api.id === filter)) filter = "";
    const byApi = el("select");
    byApi.setAttribute("aria-label", "Filter recent tokens by API");
    byApi.add(new Option("All APIs", ""));
    for (const api of apis) {
      const entry = newest(api.id);
      byApi.add(new Option((entry && apiName(entry)) || api.name, api.id));
    }
    byApi.value = filter;
    byApi.hidden = apis.length < 2;
    byApi.onchange = () => {
      filter = byApi.value;
      reset();
      fill();
    };
    fill();
    field.append(picker);
    list.append(
      el("p", "Previewing a token leaves your API assignments unchanged.", "small muted"),
      byApi,
      field,
      preview,
      btn("Clear recent tokens", disable, "danger"),
    );
    details.append(el("summary", "Recent test tokens"), list);
    section.append(details);
    details.ontoggle = () => {
      if (details.open) details.scrollIntoView({ block: "start" });
      else {
        reset();
        picker.value = "";
      }
    };
    picker.onchange = async () => {
      reset();
      if (!details.open || !section.isConnected) return;
      ui.notify("");
      const entry = entries.find((item) => item.id === picker.value);
      if (!entry) return;
      const pending = attempt;
      const valid = await ui.checkContext().catch(() => false);
      if (pending !== attempt || !details.open || !section.isConnected) return;
      const api = apiName(entry);
      if (!valid || !api || ui.revision !== revision || ui.assignmentBlock?.()) {
        picker.value = "";
        return ui.notify("API unavailable. Refresh APIs before choosing a recent token.");
      }
      const facts = values.describe(entry.id);
      const heading = el("div", "", "row");
      heading.append(el("h3", `#${entry.ordinal} · ${api}`), description(facts));
      preview.append(heading, el("small", `Supplied by you · ${utc(entry.saved)}`, "muted"));
      updateClock = inspectionClock(preview, facts, ui);
      cleanup = tokenActions(
        preview,
        { id: entry.id, source: "Manual" },
        values,
        ui,
        facts,
        "site",
      );
      const latest = newest(entry.apiId);
      const actions = el("div", "", "actions");
      const result = el("div", "", "stack");
      result.setAttribute("role", "region");
      result.setAttribute("aria-label", "Compared saved tokens");
      if (latest && latest !== entry) {
        const compare = btn(`Compare with latest save (#${latest.ordinal})`, () => {
          const before = values.revealForView(entry.id);
          const after = values.revealForView(latest.id);
          if (!before || !after) return;
          compareTokens(result, before, after);
          result.scrollIntoView({ block: "nearest" });
        });
        actions.append(compare);
      }
      actions.append(
        btn("Remove from list", () => {
          reset();
          values.drop(entry.id);
          entries.splice(entries.indexOf(entry), 1);
          const parent = section.parentElement;
          if (!parent) return;
          render(parent, ui);
          const next = parent.querySelector<HTMLDetailsElement>("details");
          if (next) next.open = true;
          (next?.querySelector<HTMLElement>("summary") ?? parent.querySelector("input"))?.focus();
          ui.notify(`Removed #${entry.ordinal}. Your API assignment is unchanged.`);
        }),
      );
      preview.append(actions, result);
      field.scrollIntoView({ block: "start" });
    };
  }

  return {
    render,
    tick: () => updateClock?.(),
    remember,
    prune,
    leave,
    clear() {
      leave();
      forget();
    },
    get enabled() {
      return enabled;
    },
    get size() {
      return entries.length;
    },
  };
}
