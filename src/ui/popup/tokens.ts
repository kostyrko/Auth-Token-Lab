import { TestSessions } from "../../application/test-sessions";
import { tokenEditor } from "./token-editor";
import { btn, type DemoChange, el, type Panel, type Summary } from "./ui";

export type TokenPanel = Panel & {
  summaries: () => Summary[];
  prune: (ids: string[]) => void;
  applyDemo: (change: DemoChange) => void;
};

export function createTokens(): TokenPanel {
  const sessions = new TestSessions();
  let closeEditor: (() => void) | undefined;
  function leave() {
    closeEditor?.();
    closeEditor = undefined;
  }
  return {
    render(root, ui) {
      leave();
      const selected = ui.selected;
      ui.selected = null;
      function edit(target: string | null) {
        leave();
        root.replaceChildren();
        closeEditor = tokenEditor(
          root,
          ui,
          target,
          (raw, ids) => sessions.create(raw, ids),
          () => {
            leave();
            ui.refresh();
          },
        );
      }
      const add = btn("Add token", () => edit(null), "primary");
      add.disabled = !ui.services.length;
      root.append(add);
      if (!ui.services.length)
        root.append(el("p", "Add a service alias before assigning a test token.", "small muted"));
      for (const session of sessions.list()) {
        const card = el("section", "", "card stack");
        const names = ui.services.filter((s) => session.services.includes(s.id)).map((s) => s.name);
        card.append(
          el("h3", `Session ${session.id}`),
          el("p", names.join(" + ")),
          el("span", "••••••••"),
        );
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
    },
    prune(ids) {
      leave();
      sessions.prune(ids);
    },
    applyDemo() {},
  };
}
