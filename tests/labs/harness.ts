// Isolate panel tests from extension permissions, page data and the OS clipboard.
import { createCompare } from "../../src/ui/popup/compare";
import { createGenerate } from "../../src/ui/popup/generate";
import { createInject } from "../../src/ui/popup/inject";
import { btn, el, type Panel, type UI, type View } from "../../src/ui/popup/ui";

const compare = createCompare();
const panels: Partial<Record<View, Panel>> = {
  Compare: compare,
  Inject: createInject(compare),
  "Generate tests": createGenerate(),
};
let cookiePresent = true;
const sample = {
  id: "A",
  kind: "Demo",
  services: ["web", "management"],
  status: "IN_WINDOW",
  iat: 0,
  nbf: 0,
  exp: Math.floor(Date.now() / 1000) + 1800,
  ttl: 1800,
};
const revision = el("p", "Revision 0");
const output = el("main");
const message = el("p");
let denied = false;
let writes = 0;
const copied = el("p", "Copies 0");
let active: Panel | undefined;
const ui: UI = {
  demo: true,
  epoch: "first",
  revision: 0,
  services: [
    { id: "web", source: "Demo", name: "Web API", count: 2 },
    { id: "management", source: "Demo", name: "Management API", count: 1 },
  ],
  selected: null,
  alertLead: 300,
  expectedTtl: 1800,
  meta: () => ({
    services: ui.services,
    epoch: ui.epoch,
    summaries: [sample],
    cookiePresent,
  }),
  applyDemo: (change) => {
    if (change.cookiePresent !== undefined) cookiePresent = change.cookiePresent;
    if (change.tokenId === sample.id) {
      sample.kind = change.kind ?? sample.kind;
      sample.exp = change.exp ?? sample.exp;
    }
  },
  changed: () => {
    ui.revision++;
    revision.textContent = `Revision ${ui.revision}`;
  },
  checkContext: async () => true,
  audit: () => true,
  room: () => true,
  notify: (text) => {
    message.textContent = text;
  },
  simulate: () => {},
  copy: async () => {
    if (denied) throw new Error("Blocked");
    copied.textContent = `Copies ${++writes}`;
  },
  refresh: () => {
    output.replaceChildren();
    active?.render(output, ui);
  },
  go: (view) => {
    active?.leave?.();
    active = panels[view];
    ui.refresh();
  },
};
const controls = el("nav");
for (const name of Object.keys(panels) as View[]) {
  controls.append(btn(name, () => ui.go(name)));
}
controls.append(
  btn("Deny copy", () => {
    denied = true;
  }),
  btn("External edit", () => ui.changed()),
  btn("Switch to manual", () => {
    ui.demo = false;
    ui.refresh();
  }),
  btn("Clear panels", () => {
    for (const panel of Object.values(panels)) panel.clear();
    ui.refresh();
  }),
  btn("Other epoch", () => {
    ui.epoch = "other";
    ui.refresh();
  }),
);
document.body.append(controls, output, message, revision, copied);
ui.go("Compare");
