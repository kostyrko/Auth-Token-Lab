// Isolate panel tests from extension permissions, page data and the OS clipboard.
import { createCompare } from "../../src/ui/popup/compare";
import { btn, el, type Panel, type UI, type View } from "../../src/ui/popup/ui";

const compare = createCompare();
const panels: Partial<Record<View, Panel>> = { Compare: compare };
const output = el("main");
const message = el("p");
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
    summaries: [
      {
        id: "A",
        kind: "Demo",
        services: ["web", "management"],
        status: "IN_WINDOW",
        exp: 1800,
        ttl: 1800,
      },
    ],
    cookiePresent: true,
  }),
  applyDemo: () => {},
  changed: () => {
    ui.revision++;
  },
  checkContext: async () => true,
  audit: () => true,
  room: () => true,
  notify: (text) => {
    message.textContent = text;
  },
  simulate: () => {},
  copy: async () => {},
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
  btn("Clear panels", () => {
    for (const panel of Object.values(panels)) panel.clear();
    ui.refresh();
  }),
  btn("Other epoch", () => {
    ui.epoch = "other";
    ui.refresh();
  }),
);
document.body.append(controls, output, message);
ui.go("Compare");
