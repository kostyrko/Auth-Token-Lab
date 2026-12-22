import { TestSessions } from "../../application/test-sessions";
import { tokenEditor } from "./token-editor";
import { btn, type DemoChange, el, type Panel, type Summary } from "./ui";

export type TokenPanel = Panel & {
  summaries: () => Summary[];
  prepareDemo: () => void;
  prune: (ids: string[]) => void;
  applyDemo: (change: DemoChange) => void;
};

export function createTokens(): TokenPanel {
  let sessions = new TestSessions();
  let seeded = false;
  let closeEditor: (() => void) | undefined;

  function leave() {
    closeEditor?.();
    closeEditor = undefined;
  }

  function prepareDemo() {
    if (seeded) return;
    seeded = true;
    sessions.create("TEST_A", ["web", "management"], "Demo");
    sessions.create("TEST_B", ["reports"], "Demo");
  }

  return {
    prepareDemo,
    render(root, ui) {
      leave();
      if (ui.demo) prepareDemo();
      const selected = ui.selected;
      ui.selected = null;
      function edit(target: string | null) {
        leave();
        root.replaceChildren();
        closeEditor = tokenEditor(root, ui, target, sessions, () => {
          leave();
          ui.refresh();
        });
      }
      const add = btn("Add token", () => edit(null), "primary");
      add.disabled = !ui.services.length;
      root.append(add);
      if (!ui.services.length)
        root.append(el("p", "Add a service alias before assigning a test token.", "small muted"));
      for (const session of sessions.list()) {
        const card = el("section", "", "card stack");
        const services = ui.services.filter((s) => session.services.includes(s.id));
        const title = `Session ${session.id}`;
        card.setAttribute("aria-label", title);
        card.append(
          el("h3", title),
          el("p", services.map((s) => s.name).join(" + ")),
          el("span", "••••••••"),
        );
        const links = el("details");
        links.append(
          el("summary", session.services.length > 1 ? `Used by · Shared ${session.id}` : "Used by"),
        );
        for (const service of services) {
          const actions = el("div", "", "actions");
          actions.append(
            btn(`Change ${service.name}`, () => edit(service.id)),
            btn(`Detach ${service.name}`, () => {
              sessions.detach(session.id, [service.id]);
              ui.changed();
              ui.audit("REMOVED", session.source);
              ui.refresh();
            }),
          );
          links.append(actions);
        }
        card.append(links);
        root.append(card);
      }
      if (selected && ui.services.some((s) => s.id === selected)) edit(selected);
    },
    leave,
    summaries: () =>
      sessions
        .list()
        .map(({ id, services }) => ({ id, services, kind: "Test token", status: "UNKNOWN" })),
    clear() {
      leave();
      sessions.clear();
      sessions = new TestSessions();
      seeded = false;
    },
    prune(ids) {
      leave();
      sessions.prune(ids);
    },
    applyDemo() {},
  };
}
