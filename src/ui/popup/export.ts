import { type ExportFormat, isCurrent, type Preview, previewReport } from "../../contracts/export";
import { type Report, validateReport } from "../../contracts/report";
import { simulationSummary } from "./simulation-summary";
import { btn, el, type Panel, type UI } from "./ui";

export function createExport(simulator: { latest: () => Report | null }): Panel {
  let preview: Preview | null = null;
  let pending: Preview | null = null;
  let mounted: UI | null = null;

  function clear() {
    mounted = null;
    preview = null;
    pending = null;
  }

  function expire(ui: UI, ticket: Preview) {
    preview = null;
    ui.audit("STALE_PREVIEW", "Export", ticket.attempt);
    ui.refresh();
    ui.notify("Preview expired · STALE_PREVIEW");
  }

  function tick() {
    if (mounted && preview && !isCurrent(preview, simulator.latest(), mounted.revision)) {
      expire(mounted, preview);
    }
  }

  function open(ui: UI, format: ExportFormat) {
    if (!ui.room(2)) return ui.notify("History full");
    const result = previewReport(simulator.latest(), format, ui.revision);
    if (!result.ok) {
      ui.audit(result.code, "Export");
      return ui.notify(result.code);
    }
    const ticket = result.value;
    if (!ui.audit("PREVIEWED", "Export", ticket.attempt)) return ui.notify("History full");
    preview = ticket;
    ui.refresh();
  }

  async function copy(ui: UI, ticket: Preview) {
    if (!isCurrent(ticket, simulator.latest(), ui.revision)) return expire(ui, ticket);
    if (!ui.room(1)) return ui.notify("History full");
    // Consume this exact confirmation before yielding. Never retry a clipboard operation.
    preview = null;
    pending = ticket;
    let copied = false;
    try {
      const request = ui.copy(ticket.text);
      ui.refresh();
      await request;
      copied = true;
    } catch {
      // Clipboard exceptions can carry sensitive details.
    }
    if (pending !== ticket) return;
    pending = null;
    if (ticket.revision !== ui.revision) {
      ui.refresh();
      return;
    }
    ui.audit(copied ? "COPIED" : "COPY_DENIED", "Export", ticket.attempt);
    ui.refresh();
    ui.notify(copied ? "Copied" : "Clipboard blocked · COPY_DENIED");
  }

  function render(root: HTMLElement, ui: UI) {
    mounted = ui;
    const card = el("section", "", "card stack simulation");
    root.append(card);
    const latest = simulator.latest();
    if (!latest) {
      preview = null;
      card.append(
        el("strong", "Run a simulation first"),
        btn("Open simulator", () => ui.go("Simulator"), "primary"),
      );
      return;
    }
    const result = validateReport(latest);
    if (!result.ok) {
      preview = null;
      card.append(el("p", result.code, "danger"));
      return;
    }
    const { attempt, scenario } = result.value;
    if (preview && !isCurrent(preview, result.value, ui.revision)) {
      ui.audit("STALE_PREVIEW", "Export", preview.attempt);
      preview = null;
      card.append(el("p", "Preview expired · STALE_PREVIEW", "warning"));
    }
    card.append(
      el(
        "strong",
        `Last simulation · ${scenario.kind === "TIME" ? "Time" : "HTTP"} · Attempt ${attempt}`,
      ),
      el("p", simulationSummary(result.value), "attempt-summary"),
      el(
        "p",
        "Review the synthetic data before copying. Nothing is sent to an AI service.",
        "small muted",
      ),
    );
    if (pending) {
      card.append(el("p", "Copying…"));
      return;
    }
    const actions = el("div", "", "actions");
    const ticket = preview;
    if (!ticket) {
      for (const format of ["json", "prompt"] as const) {
        const button = btn(format === "json" ? "Preview JSON" : "Preview AI prompt", () => {
          if (button.isConnected && !pending && !preview) open(ui, format);
        });
        actions.append(button);
      }
    } else {
      const shown = el("pre", ticket.text);
      shown.dataset.testid = "export-preview";
      shown.tabIndex = 0;
      const confirm = btn(
        ticket.format === "json" ? "Copy JSON" : "Copy prompt",
        () => {
          if (!confirm.isConnected || preview !== ticket) return;
          if (shown.textContent !== ticket.text) return expire(ui, ticket);
          void copy(ui, ticket);
        },
        "primary",
      );
      const cancel = btn("Cancel", () => {
        if (!cancel.isConnected || preview !== ticket) return;
        preview = null;
        ui.audit("CANCELLED", "Export", ticket.attempt);
        ui.refresh();
        root.querySelector<HTMLButtonElement>(".actions button")?.focus();
      });
      card.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && preview === ticket) {
          event.preventDefault();
          event.stopPropagation();
          cancel.click();
        }
      });
      card.append(
        shown,
        el("p", "Confirmation expires in 60 seconds or when the session changes.", "small muted"),
      );
      actions.append(confirm, cancel);
    }
    card.append(actions);
    if (ticket) card.querySelector("pre")?.focus();
  }

  return { render, clear, leave: clear, tick };
}
