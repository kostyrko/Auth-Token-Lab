import { createDiscovery } from "../../platform/chrome/discovery";
import type { Reading } from "../../platform/chrome/read";
import { btn, el, type Service, type UI } from "./ui";

function label(group: Reading["groups"][number], groups: Reading["groups"]) {
  const { rule, version, ordinal } = group;
  if (rule === "Candidate") return `API ${ordinal}`;
  const duplicate = groups.some(
    (g) => g.id !== group.id && g.rule === rule && g.version === version,
  );
  return [rule, "API", version, duplicate ? `#${ordinal}` : ""].filter(Boolean).join(" ");
}

export function createServices(
  ui: UI,
  update: () => void,
  onLoss: () => void,
  prune: (ids: string[]) => void,
) {
  let discovery: ReturnType<typeof createDiscovery> | undefined;
  const aliases = new Map<string, string>();
  let status = "";
  let limited = false;
  let changed = false;
  let pending = false;
  let paused = false;
  let blocked = false;
  let stopped = false;
  let epoch = "";
  let attempt = 0;
  function install(snapshot: Reading) {
    const same = epoch === snapshot.epoch;
    const ids = new Set(snapshot.groups.map((g) => g.id));
    changed =
      !!epoch && (!same || ui.services.some((s) => s.source === "Detected" && !ids.has(s.id)));
    if (!same) aliases.clear();
    for (const id of aliases.keys()) if (!ids.has(id)) aliases.delete(id);
    const manual = ui.services.filter((s) => s.source === "Manual");
    if (!same) prune(manual.map((s) => s.id));
    epoch = ui.epoch = snapshot.epoch;
    ui.services = [
      ...snapshot.groups.map(
        (group): Service => ({
          id: group.id,
          name: aliases.get(group.id) ?? label(group, snapshot.groups),
          confidence: group.rule === "Candidate" ? "Candidate" : "Known prefix",
          source: "Detected",
          count: group.count,
        }),
      ),
      ...manual,
    ];
    prune(ui.services.map((s) => s.id));
    limited = snapshot.partial;
    status = snapshot.groups.length ? "" : "No observations in this document";
    ui.changed();
  }
  async function read() {
    if (!discovery || paused || blocked || pending || !ui.room(2)) return;
    const index = ++attempt;
    pending = true;
    update();
    const current = discovery;
    const result = await current.read();
    if (!result || discovery !== current) return;
    pending = false;
    if (result.ok) {
      install(result.value);
      ui.audit("Read", "APIs", index);
      if (changed) ui.audit("Reassign required", "APIs", index);
    } else {
      blocked = ["Unavailable", "Denied"].includes(result.error);
      status =
        result.error === "Unavailable"
          ? "Unavailable on this page"
          : result.error === "Denied"
            ? "Access denied"
            : result.error;
      ui.audit(result.error, "APIs", index);
      if (epoch) {
        ui.services = ui.services.filter((s) => s.source === "Manual");
        prune(ui.services.map((s) => s.id));
        aliases.clear();
        limited = false;
        changed = true;
        ui.changed();
      }
    }
    update();
  }
  function clear() {
    discovery?.dispose();
    discovery = undefined;
    epoch = "";
    aliases.clear();
    status = stopped ? "Detection stopped · Reopen to start again" : "";
    pending = paused = limited = changed = false;
    blocked = stopped;
  }
  function stop(lost: boolean) {
    stopped = true;
    clear();
    if (lost) status = "Document changed · Reopen to start again";
    ui.services = [];
    ui.selected = null;
    ui.epoch = crypto.randomUUID();
    prune([]);
    ui.changed();
    if (lost) onLoss();
    ui.audit(lost ? "Context lost" : "Stop", "APIs");
    update();
  }
  function start() {
    if (ui.demo || stopped) return;
    discovery = createDiscovery(() => stop(true));
    void read();
  }
  function edit(container: HTMLElement, service?: Service) {
    if (!ui.room(1)) return;
    const name = el("input");
    name.type = "text";
    name.autocomplete = "off";
    name.spellcheck = false;
    name.maxLength = 48;
    name.value = service?.name ?? "";
    const field = el("label", "Service alias", "field");
    field.append(name);
    function save() {
      const value = name.value.trim();
      if (!value || !name.isConnected || !ui.room(1)) return;
      if (service) {
        service.name = value;
        if (service.source === "Detected") aliases.set(service.id, value);
      } else ui.services.push({ id: crypto.randomUUID(), source: "Manual", count: 0, name: value });
      ui.changed();
      ui.audit(service ? "Rename" : "Added", "APIs");
      update();
    }
    name.onkeydown = (e) => {
      if (e.key === "Enter") save();
      if (e.key === "Escape") {
        e.preventDefault();
        update();
      }
    };
    container.replaceChildren(field, btn("Save alias", save, "primary"), btn("Cancel", update));
    name.focus();
    name.select();
  }
  function render(root: HTMLElement) {
    if (!ui.services.length) {
      const empty = el("section", "", "card empty");
      empty.append(
        el("h2", "No test sessions"),
        el("p", "Add a service alias or explore three sample services in Demo.", "muted"),
      );
      root.append(empty);
    }
    const card = el("section", "", "card stack");
    card.id = "api-list";
    card.tabIndex = -1;
    const header = el("div", "", "row");
    const count = el("h2", ui.services.length === 1 ? "1 API" : `${ui.services.length} APIs`);
    header.append(count);
    if (!ui.demo && !blocked) {
      const actions = el("div", "", "actions");
      const refresh = btn(
        status === "Read failed" || status === "Timeout" ? "Retry" : "Refresh APIs",
        () => void read(),
      );
      refresh.disabled = pending || paused;
      actions.append(
        refresh,
        btn(paused ? "Resume" : "Pause", () => {
          if (paused) {
            if (!ui.room(3)) return;
            discovery?.resume();
            paused = false;
            ui.audit("Resume", "APIs");
            void read();
          } else {
            discovery?.pause();
            paused = true;
            pending = false;
            ui.audit("Pause", "APIs");
            update();
          }
        }),
        btn("Stop", () => stop(false)),
      );
      header.append(actions);
    }
    card.append(header);
    if (!ui.demo) {
      const info = pending ? "Finding APIs…" : paused ? "Paused · Stale snapshot" : status;
      if (info) card.append(el("p", info, "muted"));
      if (limited)
        card.append(el("p", "Partial results · Limited to 500 entries and 20 groups", "warning"));
      if (changed) card.append(el("p", "Reassign required", "warning"));
    }
    const summaries = ui.meta().summaries;
    for (const service of ui.services) {
      const row = el("div", "", "stack api-item");
      const top = el("div", "", "row");
      const assigned = summaries.find((t) => t.services.includes(service.id));
      top.append(
        el("strong", service.name),
        el("span", assigned ? `Session ${assigned.id}` : "Unassigned", "badge"),
      );
      const details = el("div", "", "row");
      const label = [
        service.source,
        service.confidence,
        service.source !== "Manual"
          ? `${service.count} request${service.count === 1 ? "" : "s"}`
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
      details.append(el("span", label, "small"));
      if (!ui.demo) details.append(btn("Rename", () => edit(details, service), "quiet"));
      row.append(top, details);
      if (!assigned) {
        const assign = btn("Assign test token", () => {
          ui.selected = service.id;
          ui.refresh();
        });
        assign.disabled = pending || paused;
        row.append(assign);
      }
      card.append(row);
    }
    if (!ui.demo) {
      const actions = el("div", "", "actions");
      actions.append(btn("Add service alias", () => edit(actions)));
      card.append(actions);
    }
    root.append(card);
  }
  return {
    start,
    clear,
    render,
    state: () =>
      ui.demo
        ? "Demo only"
        : stopped
          ? "Stopped"
          : paused
            ? "Paused"
            : blocked
              ? status
              : pending
                ? "Finding APIs…"
                : "On demand",
    verify: async () =>
      !ui.services.some((s) => s.source === "Detected") || !!(await discovery?.verify()),
  };
}
