import { createDiscovery } from "../../platform/chrome/discovery";
import { relink, type Target } from "../../platform/chrome/gate";
import type { CheckRequest, Reading } from "../../platform/chrome/read";
import { agoText } from "./latest-tokens";
import { btn, el, type Service, type UI } from "./ui";

const guidance = {
  Candidate: "A possible API. Unrecognized paths from the same origin share this label.",
  "Known prefix": "A request path matched a naming rule. Check the suggested service name.",
  "Refresh APIs": "Rescan the original tab’s recent requests without renewing any tokens.",
  Pause: "Keep the last list and pause scans and assignments. The token clock keeps running.",
  Resume: "Scan this page again to update the list.",
  Stop: "Clear all services and token assignments. Reopen the popup to scan again.",
  "Assign test token":
    "Link a pasted sample to this service in the popup. Nothing is sent to the service.",
};

function detectionHelp() {
  const help = el("details", "", "detection-help small");
  const body = el("div", "", "stack");
  for (const [term, explanation] of Object.entries(guidance)) {
    const line = el("p");
    line.append(el("strong", term), " · ", explanation);
    body.append(line);
  }
  help.append(el("summary", "How detection works"), body);
  return help;
}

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
  prune: (ids: string[], reset?: boolean) => void,
  confirmChoice: (question: string, action: () => void, details: string) => void,
  standalone = false,
  source?: Target,
  hasTestSettings: () => boolean = () => false,
  capture: { active: () => boolean; stop: () => void } = { active: () => false, stop: () => {} },
) {
  const manualOnly = standalone && !source;
  let discovery: ReturnType<typeof createDiscovery> | undefined;
  let link = source;
  // The page this view was reading. A linked window can offer to reconnect to it.
  let reloadUntil = 0;
  let lastPage: (Target & { site: string }) | undefined;
  const aliases = new Map<string, string>();
  let status = "";
  let limited = false;
  let changed = false;
  let pending = false;
  // The first scan redraws this view. Until it starts, a form opened here would be lost.
  let starting = true;
  const busy = () => pending || (starting && !ui.demo);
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
    if (!same)
      prune(
        manual.map((s) => s.id),
        true,
      );
    epoch = ui.epoch = snapshot.epoch;
    ui.services = [
      ...snapshot.groups.map(
        (group): Service => ({
          id: group.id,
          name: aliases.get(group.id) ?? label(group, snapshot.groups),
          confidence: group.rule === "Candidate" ? "Candidate" : "Known prefix",
          source: "Detected",
          count: group.count,
          last: group.last,
          renamed: aliases.has(group.id),
          ...(group.origin ? { key: `${group.origin}|${group.rule}|${group.version}` } : {}),
        }),
      ),
      ...manual,
    ];
    prune(ui.services.map((s) => s.id));
    limited = snapshot.partial;
    status = snapshot.groups.length ? "" : "No observations in this document";
    ui.changed();
  }
  async function read(check?: CheckRequest) {
    if (!discovery || paused || blocked || pending || !ui.room(2)) return;
    if (
      check &&
      (!source || !epoch || !ui.services.some((s) => s.id === check.id && s.source === "Detected"))
    )
      return;
    const previous = epoch;
    const index = ++attempt;
    pending = true;
    update();
    const current = discovery;
    const result = await current.read(check);
    if (!result || discovery !== current) return;
    pending = false;
    if (result.ok) {
      const page = current.target();
      if (page?.site) lastPage = { ...page, site: page.site };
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
        epoch = "";
        ui.services = ui.services.filter((s) => s.source === "Manual");
        prune(
          ui.services.map((s) => s.id),
          true,
        );
        aliases.clear();
        limited = false;
        changed = true;
        ui.changed();
      }
    }
    update();
    if (check && result.ok && epoch === previous) return result.value.check;
  }
  function clear() {
    discovery?.dispose();
    discovery = undefined;
    epoch = "";
    aliases.clear();
    status = stopped
      ? source
        ? "Disconnected. Open a new window from the toolbar on the page you want to test."
        : "Detection stopped · Reopen to start again"
      : "";
    pending = starting = paused = limited = changed = false;
    blocked = stopped;
  }
  function stop(lost: boolean) {
    stopped = true;
    if (!lost) capture.stop();
    clear();
    if (lost) status = "Document changed · Reopen to start again";
    ui.services = [];
    ui.selected = null;
    ui.epoch = crypto.randomUUID();
    prune([], true);
    ui.changed();
    if (lost) onLoss();
    // The tester chose Reload in this window, so link to the same tab and site again.
    if (lost && source && Date.now() < reloadUntil) void reconnect();
    ui.audit(lost ? "Context lost" : "Stop", "APIs");
    update();
  }
  function start() {
    starting = false;
    if (ui.demo || stopped) return;
    if (manualOnly) {
      blocked = true;
      status =
        "To see APIs here, open the toolbar on your test page, let it scan, then choose Separate window.";
      update();
      return;
    }
    discovery = createDiscovery(() => stop(true), link, capture.active);
    void read();
  }
  // Only on request, only the same tab, and only if it still shows the same site.
  async function reconnect() {
    if (!lastPage || !stopped) return;
    // The page may still be loading. Wait a little before giving up.
    let found = await relink(lastPage, lastPage.site);
    for (let tries = 0; !found && stopped && tries < 10; tries++) {
      await new Promise((done) => setTimeout(done, 300));
      found = await relink(lastPage, lastPage.site);
    }
    if (!stopped) return;
    if (!found)
      return ui.notify(
        "Couldn’t reconnect. The tab may be closed or on another site. Open a new window from the toolbar on your QA page.",
      );
    link = found;
    stopped = blocked = false;
    status = "";
    ui.notify("Reconnected. Tokens you pasted before the page changed were cleared.");
    start();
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
        service.renamed = true;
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
  function assignmentBlock() {
    if (paused) return "Resume detection to add or change token assignments.";
    if (busy()) return "Wait for the API scan to finish.";
    return "";
  }
  function render(root: HTMLElement) {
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
      refresh.disabled = busy() || paused;
      refresh.title = guidance["Refresh APIs"];
      const toggleLabel = paused ? "Resume" : "Pause";
      const toggle = btn(toggleLabel, () => {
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
      });
      toggle.title = guidance[toggleLabel];
      const stopButton = btn("Stop", () => {
        if (!ui.meta().summaries.length && !hasTestSettings()) return stop(false);
        confirmChoice(
          "Stop detection and clear assigned tokens?",
          () => stop(false),
          "All services, aliases, assigned and recent tokens, and copy settings will be removed. History stays in this session. Clipboard copies remain. Reopen the toolbar popup to detect APIs again.",
        );
      });
      stopButton.title = guidance.Stop;
      actions.append(refresh, toggle, stopButton);
      header.append(actions);
    }
    card.append(header);
    if (source && stopped && lastPage && !ui.demo) {
      card.append(
        el(
          "p",
          "The page reloaded, closed or moved, so its observations and pasted tokens were cleared. This window never switches to another tab by itself.",
          "small",
        ),
        btn(`Reconnect to ${lastPage.site}`, () => void reconnect(), "primary"),
      );
    }
    if (!ui.demo) {
      const info = busy() ? "Finding APIs…" : paused ? `Paused · ${assignmentBlock()}` : status;
      if (info) card.append(el("p", info, "muted"));
      if (epoch && !ui.services.some((s) => s.source === "Detected"))
        card.append(
          el(
            "p",
            "Use a feature that loads data on your QA site, then choose Refresh APIs. If nothing appears, the request may have been cached or made before the page loaded. You can also add an API by name below.",
            "small",
          ),
        );
      if (limited)
        card.append(el("p", "Partial results · Limited to 500 entries and 20 groups", "warning"));
      if (changed) card.append(el("p", "Reassign required", "warning"));
      if (!manualOnly)
        card.append(
          el(
            "p",
            "This list reads request metadata only and never collects tokens. Only Latest token per API does, once you enable it.",
            "small muted",
          ),
          detectionHelp(),
        );
    }
    const summaries = ui.meta().summaries;
    let group = "";
    for (const service of ui.services) {
      const heading = { Detected: "Found on this page", Manual: "Added by you", Demo: "" }[
        service.source
      ];
      if (heading && heading !== group) card.append(el("h3", heading, "small muted"));
      group = heading;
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
      const metadata = el("span", label, "small");
      if (service.confidence === "Candidate" || service.confidence === "Known prefix")
        metadata.title = guidance[service.confidence];
      details.append(metadata);
      if (!ui.demo) {
        const rename = btn("Rename", () => edit(details, service), "quiet");
        rename.disabled = busy();
        details.append(rename);
      }
      row.append(top, details);
      if (service.last !== undefined) {
        const last = el("p", `Last request ${agoText(service.last)}`, "last-activity muted");
        last.title = "Measured at the last scan. Choose Refresh APIs to update it.";
        row.append(last);
      }
      if (!assigned) {
        const assign = btn("Assign test token", () => {
          ui.selected = service.id;
          ui.refresh();
        });
        assign.disabled = !!assignmentBlock();
        assign.title = assignmentBlock() || guidance["Assign test token"];
        row.append(assign);
      }
      card.append(row);
    }
    if (!ui.demo) {
      const actions = el("div", "", "actions");
      const add = btn("Add service alias", () => edit(actions));
      add.disabled = busy();
      if (add.disabled) add.title = "Wait for the API scan to finish.";
      actions.append(add);
      card.append(actions);
    }
    root.append(card);
  }
  return {
    start,
    clear,
    render,
    workspaceSource() {
      if (busy()) return "scanning" as const;
      if (paused) return "paused" as const;
      return epoch ? discovery?.target() : undefined;
    },
    target: () => (epoch && !pending && !paused && !blocked ? discovery?.target() : undefined),
    refresh: () => read(),
    observe: (check: CheckRequest) => read(check),
    stop: () => stop(false),
    connected: () => !!source && !stopped,
    followReload: () => {
      reloadUntil = Date.now() + 5000;
      if (source && stopped) void reconnect();
    },
    disconnected: () => !!source && stopped,
    site: () => (stopped ? undefined : lastPage?.site),
    assignmentBlock,
    state: () =>
      ui.demo
        ? "Demo only"
        : stopped
          ? "Stopped"
          : paused
            ? "Paused"
            : blocked
              ? status
              : busy()
                ? "Finding APIs…"
                : "On demand",
    verify: async () =>
      (!epoch && !ui.services.some((s) => s.source === "Detected")) ||
      !!(await discovery?.verify()),
  };
}
