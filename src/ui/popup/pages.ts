// The public site only uses sample data. It has no extension bootstrap, API discovery or token editor.
import { TestSessions } from "../../application/test-sessions";
import { describeToken, inspectTime, type TokenFacts } from "../../domain/token-summary";
import { accessView } from "./access";
import { createHistory } from "./history";
import { exampleJWT } from "./inspect";
import { createSimulator } from "./simulator";
import { createStorage } from "./storage";
import { appendClaims } from "./token-claims";
import { tokenClock } from "./token-clock";
import { btn, el, type Panel, type UI, type View } from "./ui";
import "./tokens.css";

function find(selector: string) {
  const node = document.querySelector<HTMLElement>(selector);
  if (!node) throw new Error("Missing demo element");
  return node;
}

const root = find("main");
const nav = find("nav");
const simulator = createSimulator();
const history = createHistory(() => ui.changed());
const panels: Partial<Record<View, Panel>> = {
  Storage: createStorage(),
  Simulator: simulator,
  History: history,
};
let sessions = new TestSessions();
let view: View = "Tokens";
let example = "";
let editing = false;
const clocks: Array<() => void> = [];

const ui: UI = {
  demo: true,
  services: ["Web", "Management", "Reports"].map((name) => ({
    id: name.toLowerCase(),
    name: `${name} API`,
    count: 0,
    source: "Demo",
  })),
  epoch: "sample",
  selected: null,
  revision: 0,
  alertLead: 300,
  expectedTtl: null,
  notify: (message) => {
    find("#notice").textContent = message;
  },
  go,
  refresh: render,
  changed: () => {
    ui.revision++;
  },
  simulate: (seed) => {
    simulator.seed(seed);
    go("Simulator");
  },
  meta: () => {
    const summaries = sessions.list().map(({ id, services }) => {
      const facts = sessions.describe(id);
      const { status } = inspectTime(facts, Date.now() / 1000);
      return { id, services, status, kind: facts.kind, ...facts.dates };
    });
    const expires = sessions.describe("A").dates.exp;
    return {
      services: ui.services,
      epoch: ui.epoch,
      summaries,
      cookiePresent: true,
      ...(expires === undefined ? {} : { cookieExpiry: expires - 600 }),
    };
  },
  audit: history.audit,
  room: history.room,
  applyDemo: () => {},
  checkContext: async () => false,
  copy: async () => {
    throw new Error("Copy is unavailable in the public demo");
  },
};

function addClock(card: HTMLElement, facts: TokenFacts, id: string | null) {
  const paint = tokenClock(card, id, facts);
  const update = () => {
    const result = inspectTime(facts, Date.now() / 1000);
    paint(
      result,
      result.remaining !== null && result.remaining > 0 && result.remaining <= ui.alertLead,
    );
  };
  clocks.push(update);
  update();
}

function inspect() {
  const facts = describeToken(example);
  const card = el("section", "", "card stack inspector");
  const header = el("div", "", "row");
  header.append(el("h2", "Example JWT"), el("span", "Unverified", "badge"));
  card.append(header);
  addClock(card, facts, null);
  const access = el("details");
  access.append(el("summary", "Permissions & metadata"), accessView(example));
  access.open = true;
  card.append(access);
  appendClaims(card, facts, null);
  card.append(
    btn("Simulate expiry", () => ui.simulate({ targets: [1], ...facts.dates }), "primary"),
  );
  root.append(card);
}

function assignment() {
  const editor = el("section", "", "card stack");
  editor.append(
    el("h2", "Change Management API"),
    el("p", "Use the built-in TEST_C sample for this service. Web API will keep Session A."),
  );
  const scope = btn("Only Management API", () => {
    scope.setAttribute("aria-pressed", "true");
    summary.hidden = false;
    replace.disabled = false;
  });
  const summary = el("p", "Management API · A → C", "small muted");
  summary.hidden = true;
  const replace = btn(
    "Replace assignment",
    () => {
      if (!editor.isConnected || replace.disabled) return;
      const saved = sessions.create("TEST_C", ["management"], "Demo");
      if ("error" in saved) return;
      sessions.updateDemo(saved.id, "Demo", Math.floor(Date.now() / 1000) + 1800);
      ui.changed();
      ui.audit("ASSIGNED", "Manual");
      go("Tokens");
      ui.notify("Management API now uses Session C. Web API and Reports API are unchanged.");
    },
    "primary",
  );
  replace.disabled = true;
  scope.setAttribute("aria-pressed", "false");
  const actions = el("div", "", "actions");
  actions.append(
    replace,
    btn("Cancel", () => go("Tokens")),
  );
  editor.append(scope, summary, actions);
  root.append(editor);
  scope.focus({ preventScroll: true });
}

function tokens() {
  if (editing) return assignment();
  const toolbar = el("div", "", "row");
  toolbar.append(
    el("h2", `3 APIs · ${sessions.list().length} tokens`),
    btn("Try example JWT", () => {
      if (location.hash === "#example") go("Inspect");
      else location.hash = "example";
    }),
  );
  root.append(toolbar);
  for (const session of sessions.list()) {
    const { id, services } = session;
    const facts = sessions.describe(id);
    const card = el("section", "", "stack card token-card");
    card.setAttribute("aria-label", `Session ${id}`);
    const title = el("div", "", "row");
    title.append(
      el("h3", `Session ${id}`),
      el("span", services.length > 1 ? "Shared" : "Independent", "badge"),
    );
    const names = ui.services.filter((item) => services.includes(item.id)).map((item) => item.name);
    card.append(title, el("p", names.join(" + "), "token-services"));
    addClock(card, facts, id);
    if (services.length > 1) {
      const links = el("details");
      links.append(
        el("summary", "Used by · Shared A"),
        el("p", "Keep Web API on A and move Management to a new session.", "muted small"),
        btn("Change Management API", () => {
          editing = true;
          render();
        }),
      );
      card.append(links);
    }
    appendClaims(card, facts, null);
    card.append(
      btn("Simulate", () =>
        ui.simulate({ tokenId: id, targets: services.map((_, i) => i + 1), ...facts.dates }),
      ),
    );
    root.append(card);
  }
}

function render() {
  clocks.length = 0;
  ui.notify("");
  root.replaceChildren();
  nav.replaceChildren();
  for (const item of ["Tokens", "Storage", "Simulator", "History"] as const) {
    const button = btn(item, () => go(item));
    if (item === view || (item === "Tokens" && view === "Inspect"))
      button.setAttribute("aria-current", "page");
    nav.append(button);
  }
  if (view === "Inspect") inspect();
  else if (view === "Tokens") tokens();
  else panels[view]?.render(root, ui);
  if (view === "Simulator") {
    root.querySelector(".sim-outcome")?.scrollIntoView({ block: "nearest" });
  }
}

function go(next: View) {
  panels[view]?.leave?.();
  editing = false;
  view = next;
  render();
  root.focus({ preventScroll: true });
}

function reset() {
  // URLs only choose the tutorial. Never interpret query strings or fragments as token data.
  const jwt = location.hash === "#example";
  find("#expiry-steps").hidden = !jwt;
  find("#shared-steps").hidden = jwt;
  for (const link of document.querySelectorAll<HTMLAnchorElement>(".choices a")) {
    if (link.hash === (jwt ? "#example" : "#demo")) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  for (const panel of Object.values(panels)) panel.clear();
  sessions.clear();
  sessions = new TestSessions();
  sessions.seedDemo(Date.now() / 1000);
  ui.changed();
  example = exampleJWT();
  go(jwt ? "Inspect" : "Tokens");
}

const theme = matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  document.documentElement.dataset.theme = theme.matches ? "dark" : "light";
}
theme.addEventListener("change", applyTheme);
applyTheme();
find("#reset").onclick = reset;
for (const link of document.querySelectorAll<HTMLAnchorElement>(".choices a")) {
  link.onclick = () => {
    if (location.hash === link.hash) go(link.hash === "#example" ? "Inspect" : "Tokens");
  };
}
window.addEventListener("hashchange", reset);
window.setInterval(() => {
  for (const update of clocks) update();
  panels[view]?.tick?.();
}, 1000);
reset();
