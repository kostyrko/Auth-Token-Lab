import { createTokens } from "../../../src/ui/popup/tokens";
import { btn, el, type UI } from "../../../src/ui/popup/ui";

// Standalone component fixture. It never uses the real browser clipboard or accesses a tab.
const tokens = createTokens();
const root = el("main");
const notification = el("p");
const receipt = el("p", "No write");
const alerts = el("p", "0");
alerts.id = "alerts";
let count = 0;
receipt.id = "receipt";
let resolveWrite: (() => void) | undefined;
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
  audit: (code) => {
    if (code === "EXPIRING") alerts.textContent = String(++count);
    return true;
  },
  room: () => true,
  copy: async () => {
    throw new Error("Denied");
  },
  go: () => {},
  simulate: (seed) => {
    const keys = Object.keys(seed).sort().join(",");
    receipt.textContent =
      keys === "exp,iat,nbf,targets,tokenId" && seed.targets.join(",") === "1,2"
        ? "Times only"
        : "Unexpected";
    if (seed.exp !== undefined) seed.exp += 3600;
  },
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
  receipt,
  alerts,
  btn("Tick", () => tokens.tick?.()),
  btn("Accept writes", () => {
    ui.copy = async (text) => {
      receipt.textContent =
        text === "TEST_A"
          ? "Raw A"
          : text === "Bearer TEST_A"
            ? "Bearer A"
            : text === "Bearer TEST_B"
              ? "Bearer B"
              : "Unexpected";
    };
  }),
  btn("Defer write", () => {
    ui.copy = () =>
      new Promise<void>((resolve) => {
        resolveWrite = resolve;
      });
  }),
  btn("Complete write", () => resolveWrite?.()),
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
