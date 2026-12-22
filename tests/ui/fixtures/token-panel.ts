import { createTokens } from "../../../src/ui/popup/tokens";
import { btn, el, type UI } from "../../../src/ui/popup/ui";

// Standalone component fixture. It never uses the real browser clipboard or accesses a tab.
const tokens = createTokens();
const root = el("main");
const notification = el("p");
notification.setAttribute("role", "status");
const ui: UI = {
  demo: false,
  services: ["Web", "Management", "Reports"].map((name) => ({
    id: name.toLowerCase(),
    name: `${name} API`,
    source: "Manual",
    count: 0,
  })),
  selected: null,
  epoch: "test",
  revision: 0,
  alertLead: 300,
  expectedTtl: 1800,
  notify: (message) => {
    notification.textContent = message;
  },
  changed: () => {
    ui.revision++;
  },
  refresh: () => {
    root.replaceChildren();
    tokens.render(root, ui);
  },
  checkContext: async () => true,
  audit: () => true,
  room: () => true,
  copy: async () => {
    throw new Error("Denied");
  },
  go: () => {},
  simulate: () => {},
  applyDemo: () => {},
  meta: () => ({
    epoch: ui.epoch,
    services: ui.services,
    summaries: tokens.summaries(),
    cookiePresent: false,
  }),
};
document.body.append(
  root,
  notification,
  btn("Clear session", () => {
    tokens.clear();
    ui.refresh();
  }),
  btn("Demo", () => {
    tokens.clear();
    ui.demo = true;
    ui.refresh();
  }),
  btn("Invalidate assignment", () => {
    ui.checkContext = async () => {
      ui.revision++;
      return true;
    };
  }),
);
ui.refresh();
