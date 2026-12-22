import { version } from "../../../package.json";
import { createSimulator } from "./simulator";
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
const dialog = find<HTMLDialogElement>("dialog");
const theme = window.matchMedia("(prefers-color-scheme: dark)");
const simulator = createSimulator();
const panels: Partial<Record<View, Panel>> = { Simulator: simulator };
let view: View = "Tokens";
let serial = 1;
let confirmAction: (() => void) | undefined;
let themeName = "System";
let messageTimer: number | undefined;

function notify(message: string) {
  window.clearTimeout(messageTimer);
  notice.textContent = message;
  if (message) messageTimer = window.setTimeout(() => notify(""), 4500);
}
function confirmChoice(question: string, action: () => void) {
  find("#question").textContent = question;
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
  checkContext: async () => true,
  copy: (text) => navigator.clipboard.writeText(text),
  meta: () => ({ services: ui.services, epoch: ui.epoch, summaries: [], cookiePresent: ui.demo }),
  applyDemo: () => {},
  audit: () => true,
  room: () => true,
};

function endSession() {
  panels[view]?.leave?.();
  for (const panel of Object.values(panels)) panel.clear();
  notify("");
  ui.services = [];
  ui.selected = null;
  ui.demo = false;
  ui.epoch = crypto.randomUUID();
  ui.changed();
  main.replaceChildren();
}
function reset(demo: boolean) {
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
  go("Tokens");
}
function switchMode() {
  confirmChoice("Switching modes clears this session.", () => reset(!ui.demo));
}
function go(next: View) {
  panels[view]?.leave?.();
  view = next;
  notify("");
  render();
  main.scrollTop = 0;
  main.focus({ preventScroll: true });
}
function syncTheme() {
  document.documentElement.dataset.theme =
    themeName === "System" ? (theme.matches ? "dark" : "light") : themeName.toLowerCase();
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
    el("p", "Preferences last until this popup closes.", "muted"),
  );
  main.append(section);
}
function serviceList() {
  if (!ui.services.length) {
    const card = el("section", "", "card empty");
    card.append(
      el("h2", "No test sessions"),
      el("p", "Open Demo to explore three sample services.", "muted"),
    );
    main.append(card);
    return;
  }
  const list = el("section", "", "card stack");
  list.append(el("h2", `${ui.services.length} APIs`));
  for (const service of ui.services) {
    const row = el("div", "", "row");
    row.append(
      el("strong", service.name),
      el("span", `${service.source} · ${service.count} requests`, "badge"),
    );
    list.append(row);
  }
  main.append(list);
}
function render() {
  mode.textContent = ui.demo ? "Exit Demo" : "Demo";
  find("#context").textContent = ui.demo
    ? "Demo · orion.example.test"
    : `Current tab · Session ${serial}`;
  nav.replaceChildren();
  const views: View[] = ["Tokens", ...(Object.keys(panels) as View[])];
  for (const item of views) {
    const button = btn(item, () => go(item));
    if (view === item) button.setAttribute("aria-current", "page");
    nav.append(button);
  }
  main.replaceChildren();
  if (view === "Settings") settings();
  else if (view === "Tokens") serviceList();
  else panels[view]?.render(main, ui);
}
mode.onclick = switchMode;
find("#settings").onclick = () => go("Settings");
find("#clear").onclick = () => confirmChoice("Clear session?", () => reset(false));
find("#version").textContent = `v${version}`;
theme.addEventListener("change", syncTheme);
let interval: number;
window.addEventListener("pageshow", () => {
  interval = window.setInterval(() => {
    for (const panel of Object.values(panels)) panel.tick?.();
  }, 1000);
});
window.addEventListener("pagehide", () => {
  window.clearInterval(interval);
  endSession();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) reset(false);
});
syncTheme();
render();
