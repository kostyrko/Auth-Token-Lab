import {
  type Change,
  canRestore,
  changes,
  matches,
  type Plan,
  preview,
  type Target,
  targets,
} from "../../domain/demo-plan";
import { choice } from "./choices";
import type { createCompare } from "./compare";
import { btn, el, type UI } from "./ui";

function describe(point: Plan["before"] | Plan["after"]) {
  if ("cookiePresent" in point) return point.cookiePresent ? "Present" : "Missing";
  return `${point.kind} · exp ${new Date(point.exp * 1000).toISOString()}`;
}

export function createInject(compare: ReturnType<typeof createCompare>) {
  let target: Target = targets[0];
  let change: Change = changes[0];
  let pending: Plan | null = null;
  let undo: Plan | null = null;

  function leave() {
    pending = null;
  }

  function clear() {
    leave();
    undo = null;
    target = targets[0];
    change = changes[0];
  }

  function apply(ui: UI, plan: Plan, restore: boolean) {
    const revision = ui.revision;
    compare.capture(ui, "Before");
    ui.applyDemo(restore ? plan.before : plan.after);
    if (ui.revision === revision) ui.changed();
    compare.capture(ui, "After");
    undo = restore ? null : plan;
    ui.notify(
      restore
        ? "Demo restored. Review the change in Compare."
        : "Demo updated. Review the change in Compare.",
    );
    ui.refresh();
  }

  function render(root: HTMLElement, ui: UI) {
    root.append(el("h2", "Inject · Demo only"));
    if (!ui.demo) {
      clear();
      root.append(el("p", "Open Demo to work on a synthetic copy.", "muted"));
      return;
    }
    function planChange() {
      if (!ui.demo || !ui.room(1)) return;
      const plan = preview(ui.meta(), target, change, ui.revision, Math.floor(Date.now() / 1000));
      if (!plan) return ui.notify("Sample unavailable or already in this state.");
      if (!ui.audit("PREVIEWED", "Demo")) return;
      pending = plan;
      ui.refresh();
    }

    const form = el("section", "", "stack card");
    form.append(
      choice<Target>("Demo target", targets, target, (value) => {
        pending = null;
        target = value;
        ui.refresh();
      }),
    );
    if (target === targets[0]) {
      form.append(
        el(
          "p",
          "Remove qa_session for orion.example.test at /. The /web entry stays in place.",
          "small muted",
        ),
      );
    } else {
      form.append(
        choice<Change>("Change", changes, change, (value) => {
          pending = null;
          change = value;
          ui.refresh();
        }),
      );
    }
    const plan = pending;
    if (!plan) {
      form.append(btn("Preview", planChange, "primary"));
      const previous = undo;
      if (previous) {
        const restore = () => {
          if (undo !== previous || pending) return;
          if (!ui.demo || !canRestore(previous, ui.meta(), ui.revision)) {
            undo = null;
            ui.audit("RESTORE_CONFLICT", "Demo");
            ui.notify("Demo changed. Preview a new change to continue.");
            return ui.refresh();
          }
          if (!ui.room(1) || !ui.audit("RESTORED", "Demo")) return;
          undo = null;
          apply(ui, previous, true);
        };
        form.append(
          el("p", `Last change · ${previous.target} · ${previous.effect}`, "muted"),
          btn("Restore", restore),
        );
      }
    } else {
      const names = plan.services.map(
        (id) => ui.services.find((item) => item.id === id)?.name ?? "Previous service",
      );
      const actions = el("div", "", "actions");
      const confirm = () => {
        if (pending !== plan) return;
        pending = null;
        if (
          !ui.demo ||
          !matches(plan, ui.meta(), ui.revision, target, change, Math.floor(Date.now() / 1000))
        ) {
          ui.audit("STALE_PREVIEW", "Demo");
          ui.notify("Preview expired. Review the current sample.");
          return ui.refresh();
        }
        if (!ui.room(1) || !ui.audit("INJECTED", "Demo")) return ui.refresh();
        apply(ui, plan, false);
      };
      actions.append(
        btn("Cancel", () => {
          if (pending !== plan) return;
          pending = null;
          ui.audit("CANCELLED", "Demo");
          ui.refresh();
        }),
        btn("Confirm", confirm, "primary"),
      );
      form.append(
        el("h3", plan.effect),
        el("p", `Before · ${describe(plan.before)}`),
        el("p", `After · ${describe(plan.after)}`),
        el("p", `Affected APIs · ${names.join(", ") || "None"}`),
        el("p", "This Demo copy only. No browser tabs or site data will change.", "warning"),
        actions,
      );
    }
    root.append(form);
  }
  function historyImpact() {
    return undo
      ? ["Removes the option to restore the last Demo change. The change stays in place."]
      : [];
  }
  return { render, leave, clear, historyImpact };
}
