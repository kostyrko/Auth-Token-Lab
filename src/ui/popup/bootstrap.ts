import { version } from "../../../package.json";
import { claimWorkspace, openWorkspace } from "../../platform/chrome/workspace";
import { createCompare } from "./compare";
import { createExport } from "./export";
import { createGenerate } from "./generate";
import { createHistory } from "./history";
import { createInject } from "./inject";
import { createInspector } from "./inspect";
import { type Observation, renderMissingEntry, renderObservation } from "./missing-entry";
import { createServices } from "./services";
import { createSimulator } from "./simulator";
import { createStorage } from "./storage";
import { createTabTest } from "./tab-test";
import { createTokens } from "./tokens";
import { btn, el, type Panel, type UI, type View } from "./ui";

function find<T extends HTMLElement = HTMLElement>(selector: string) {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error("Missing UI element");
  return node;
}
const main = find("main");
const nav = find("nav");
const mode = find("#mode");
const notice = find("#notice");
const dialog = find<HTMLDialogElement>("#confirm");
const guide = find<HTMLDialogElement>("#guide");
const tutorialExample = location.hash === "#example";
const tutorialDemo = location.hash === "#demo";
const standalone = location.hash === "#workspace" || tutorialExample || tutorialDemo;
document.documentElement.classList.toggle("workspace", standalone);
const theme = window.matchMedia("(prefers-color-scheme: dark)");
const tokens = createTokens();
const inspector = createInspector(tutorialExample);
const historyPanel = createHistory(
  () => {
    ui.changed();
    panels.Export?.clear();
    panels.Compare?.clear();
    panels.Inject?.clear();
    panels["Generate tests"]?.clear();
  },
  () => Object.values(panels).flatMap((panel) => panel.historyImpact?.() ?? []),
);
const simulator = createSimulator(historyPanel.remember);
const panels: Partial<Record<View, Panel>> = {
  Inspect: inspector,
  Storage: createStorage(),
  Simulator: simulator,
  History: historyPanel,
  Export: createExport(simulator),
};
let writes = 0;
let view: View = tutorialExample ? "Inspect" : "Tokens";
let cookiePresent = false;
let cookieExpiry: number | undefined;
let serial = 1;
let confirmAction: (() => void) | undefined;
let themeName = "System";
let messageTimer: number | undefined;
let observation: Observation | undefined;

function notify(message: string) {
  window.clearTimeout(messageTimer);
  notice.textContent = message;
  if (message) messageTimer = window.setTimeout(() => notify(""), 4500);
}
function confirmChoice(
  question: string,
  action: () => void,
  details = "This clears tokens, assignments and history in this window. Clipboard copies remain. Clearing this session won’t restore entries removed from a site.",
  confirmLabel = "Continue",
) {
  find("#details").textContent = details;
  find("#question").textContent = question;
  find("#continue").textContent = confirmLabel;
  confirmAction = action;
  dialog.showModal();
}
find("#cancel").onclick = () => dialog.close();
dialog.onclose = () => {
  if (dialog.open) return;
  confirmAction = undefined;
};
find("#continue").onclick = () => {
  dialog.close();
  confirmAction?.();
};

const ui: UI = {
  demo: false,
  services: [],
  epoch: crypto.randomUUID(),
  selected: null,
  revision: 0,
  expectedTtl: null,
  alertLead: 300,
  notify,
  go,
  refresh: render,
  changed: () => {
    ui.revision++;
  },
  switchMode,
  simulate: (seed) => {
    simulator.seed(seed);
    go("Simulator");
  },
  checkContext: async () => services.verify(),
  assignmentBlock: () => services.assignmentBlock(),
  copy: async (text) => {
    if (!historyPanel.room(writes + 1)) throw new Error("History full");
    writes++;
    try {
      await navigator.clipboard.writeText(text);
    } finally {
      writes--;
    }
  },
  meta: () => ({
    services: ui.services,
    epoch: ui.epoch,
    summaries: tokens.summaries(),
    cookiePresent,
    ...(cookieExpiry === undefined ? {} : { cookieExpiry }),
  }),
  applyDemo: () => {},
  audit: historyPanel.audit,
  room: (n) => {
    if (historyPanel.room(n + writes)) return true;
    notify("History full · Clear history to continue");
    return false;
  },
};

const source = location.hash === "#workspace" ? await claimWorkspace() : undefined;
const services = createServices(
  ui,
  () => {
    if (view === "Tokens" || view === "Storage" || view === "Site") render();
  },
  () => {
    const result = view === "Storage" ? observation : undefined;
    endSession();
    // Keep only fixed outcome choices when the tested app redirects to sign-in.
    if (result) observation = result;
    else go("Tokens");
  },
  tokens.prune,
  confirmChoice,
  standalone,
  source,
);
panels.Site = createTabTest(tokens.testSessions, services, () => {
  confirmChoice(
    "Stop testing this tab?",
    () => {
      services.stop();
      panels.Site?.clear();
      go("Tokens");
    },
    "This clears all APIs, aliases and assigned tokens. History stays in this window. Reopen the toolbar popup to start again.",
    "Stop testing",
  );
});
function endSession() {
  observation = undefined;
  services.clear();
  tokens.clear();
  if (guide.open) guide.close();
  if (dialog.open) dialog.close();
  panels[view]?.leave?.();
  for (const panel of Object.values(panels)) panel.clear();
  notify("");
  ui.services = [];
  ui.selected = null;
  cookiePresent = false;
  cookieExpiry = undefined;
  ui.demo = false;
  ui.epoch = crypto.randomUUID();
  ui.changed();
  main.replaceChildren();
}
function reset(demo: boolean, destination: View = "Tokens") {
  endSession();
  serial++;
  ui.demo = demo;
  if (demo)
    ui.services = ["Web", "Management", "Reports"].map((name, i) => ({
      id: name.toLowerCase(),
      name: `${name} API`,
      count: [2, 1, 1][i] ?? 1,
      source: "Demo",
    }));
  if (demo) {
    cookiePresent = true;
    tokens.prepareDemo();
    const expiry = tokens.summaries().find((token) => token.id === "A")?.exp;
    if (expiry !== undefined) cookieExpiry = expiry - 600;
  }
  go(destination);
  services.start();
}
function switchMode() {
  const storage = view === "Storage" && !ui.demo;
  confirmChoice(
    "Switching modes clears this session.",
    () => reset(!ui.demo, storage ? "Storage" : "Tokens"),
    ui.demo
      ? "Return to your workspace and discard the Demo session."
      : "Demo replaces current tokens, assignments and history with two synthetic sessions and sample storage.",
  );
}
function go(next: View) {
  observation = undefined;
  if (view === "Inspect" && next === "Simulator") {
    const seed = inspector.simulationSeed();
    if (seed) simulator.seed(seed);
  }
  tokens.leave?.();
  panels[view]?.leave?.();
  view = next;
  notify("");
  render();
  main.scrollTop = 0;
  if (view === "Inspect") main.querySelector("input")?.focus();
  else main.focus({ preventScroll: true });
}
function syncTheme() {
  document.documentElement.dataset.theme =
    themeName === "System" ? (theme.matches ? "dark" : "light") : themeName.toLowerCase();
}
function minutes(
  title: string,
  initial: number | null,
  required: boolean,
  change: (value: number | null) => void,
) {
  const field = el("label", title, "field");
  const input = el("input");
  input.type = "number";
  input.min = required ? "0" : "1";
  input.max = "525600";
  input.value = initial === null ? "" : String(initial / 60);
  input.placeholder = "Not set";
  input.required = required;
  input.onchange = () => {
    if (!input.reportValidity()) return;
    change(input.value === "" ? null : input.valueAsNumber * 60);
    ui.changed();
  };
  field.append(input);
  return field;
}
function settings() {
  const section = el("section", "", "card stack");
  const label = el("label", "Theme", "field");
  const select = el("select");
  for (const name of ["System", "Light", "Dark"])
    select.add(new Option(name, name, false, themeName === name));
  select.onchange = () => {
    themeName = select.value;
    syncTheme();
  };
  label.append(select);
  section.append(
    el("h2", "Settings"),
    label,
    minutes("Expected TTL (minutes)", ui.expectedTtl, false, (value) => {
      ui.expectedTtl = value;
    }),
    minutes("Expiry warning (minutes, 0 to disable)", ui.alertLead, true, (value) => {
      ui.alertLead = value ?? 0;
    }),
    el("p", "Preferences last until this session ends.", "muted"),
    el("h3", "Permissions"),
    el("p", `API detection · ${services.state()}`),
    el(
      "p",
      "Refresh APIs checks recent requests on the original page without reading headers or cookies. Storage can check for one key by name and remove it after you confirm.",
      "small",
    ),
    btn("Back to tokens", () => go("Tokens")),
  );
  main.append(section);
}
function render() {
  mode.textContent = ui.demo ? "Exit Demo" : "Demo";
  mode.title = ui.demo
    ? "Leave the synthetic session"
    : "Explore two sample tokens and simulated storage";
  find("#context").textContent = ui.demo
    ? "Demo · orion.example.test"
    : services.connected()
      ? "Linked to original tab"
      : standalone
        ? "Manual workspace"
        : `Current tab · Session ${serial}`;
  nav.replaceChildren();
  const views: View[] = ["Tokens", ...(Object.keys(panels) as View[])];
  for (const item of views) {
    if (item === "Inspect" || item === "Site") continue;
    const button = btn(item, () => go(item));
    if (view === item || ((view === "Inspect" || view === "Site") && item === "Tokens"))
      button.setAttribute("aria-current", "page");
    nav.append(button);
  }
  main.replaceChildren();
  if (view === "Settings") settings();
  else if (view === "Tokens") {
    if (services.target() && !ui.demo) {
      const start = el("div", "", "row tab-start");
      start.append(
        btn("Test this tab", () => go("Site"), "primary"),
        el("span", "Copy your test token or check JWT claims by API.", "small muted"),
      );
      main.append(start);
    }
    const editor = el("div", "", "stack");
    main.append(editor);
    tokens.render(editor, ui);
    services.render(main);
  } else {
    const target = services.target();
    if (view === "Storage" && target && !ui.demo) {
      if (!standalone)
        main.append(
          el(
            "p",
            "Open Separate window before you start to keep this check visible while you use the site.",
            "small muted",
          ),
        );
      renderMissingEntry(
        main,
        target,
        () => view === "Storage" && services.target() === target,
        (result) => {
          observation = result;
        },
      );
    } else if (view === "Storage" && observation) {
      const card = el("section", "", "card stack");
      main.append(card);
      renderObservation(card, observation);
    } else panels[view]?.render(main, ui);
  }
}
document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.key !== "Escape" || dialog.open || guide.open) return;
  if (view === "Site") {
    event.preventDefault();
    go("Tokens");
    main.querySelector<HTMLButtonElement>(".tab-start button")?.focus();
    return;
  }
  if (view === "Inspect") {
    event.preventDefault();
    go("Tokens");
    main.querySelector<HTMLButtonElement>(".inspect-btn")?.focus();
  }
  if (view === "Settings") {
    event.preventDefault();
    go("Tokens");
    find("#settings").focus();
  }
});
find("#help").onclick = () => guide.showModal();
find("#close-guide").onclick = () => guide.close();
function openGuide() {
  if (guide.open) guide.close();
  const open = () => window.open("guide.html", "_blank", "noopener,noreferrer");
  if (standalone) {
    open();
    return;
  }
  confirmChoice(
    "Open the guide in a new tab?",
    open,
    "Opening the guide may close the toolbar popup and clear this session, including tokens, assignments and history. The guide receives no session data.",
  );
}
find("#open-guide").onclick = openGuide;
find("#guide-shortcut").onclick = openGuide;
find("#separate-window").hidden = standalone;
find("#separate-window").onclick = () => {
  const origin = services.workspaceSource();
  if (origin === "scanning") return notify("Wait for API detection to finish, then try again.");
  const target = origin === "paused" ? undefined : origin;
  confirmChoice(
    "Open a separate window?",
    () => {
      if (target) {
        if (target !== services.workspaceSource())
          return notify("Page changed. Reopen the toolbar popup.");
        void openWorkspace(target).then((opened) => {
          if (!opened) notify("Couldn’t open the window. Reopen the toolbar popup and try again.");
        });
        return;
      }
      window.open(
        "popup.html#workspace",
        "_blank",
        "popup,noopener,noreferrer,width=540,height=750",
      );
    },
    target
      ? "The new window will scan this page for APIs. It stays linked to this tab when you switch tabs. Tokens, custom names and history won’t transfer."
      : origin === "paused"
        ? "Detection is paused. To see APIs in the new window, cancel and choose Resume first. Otherwise, the new window will start empty."
        : "The new window stays open when you switch tabs. It starts empty with API detection off. Your tokens, history and detected APIs won’t transfer.",
    "Open window",
  );
};
mode.onclick = switchMode;
find("#settings").onclick = () => go("Settings");
find("#clear").onclick = () => confirmChoice("Clear session?", () => reset(false));
find("#version").textContent = `v${version}`;
if (import.meta.env.MODE === "labs") {
  const compare = createCompare();
  panels.Compare = compare;
  panels.Inject = createInject(compare);
  panels["Generate tests"] = createGenerate();
  ui.applyDemo = (change) => {
    if (!ui.demo) return;
    if (change.cookiePresent !== undefined) cookiePresent = change.cookiePresent;
    else tokens.applyDemo(change);
  };
  find("#version").append(" · Experimental");
}
theme.addEventListener("change", syncTheme);
function startClock() {
  return window.setInterval(() => {
    tokens.tick?.();
    for (const panel of Object.values(panels)) panel.tick?.();
  }, 1000);
}
// The initial pageshow may have fired while the window awaited its source tab.
let interval = startClock();
window.addEventListener("pagehide", () => {
  window.clearInterval(interval);
  endSession();
});
window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  interval = startClock();
  reset(false);
});
syncTheme();
if (tutorialDemo) reset(true);
else {
  render();
  services.start();
}
