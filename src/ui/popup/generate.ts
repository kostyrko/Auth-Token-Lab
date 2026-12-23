import {
  caseIds,
  catalog,
  createSuite,
  type Layer,
  layers,
  type Selected,
} from "../../domain/suite";
import { type Format, formats, suiteArtifact } from "../../domain/suite-export";
import { choice } from "./choices";
import { btn, el, type UI } from "./ui";

function criteria(id: Selected["id"]) {
  const options = catalog[id].options;
  return [
    { label: "No criterion · NONE", source: "NONE", value: null },
    { label: `${options[0]} · FIXTURE`, source: "FIXTURE", value: options[0] ?? null },
    ...options.map((value) => ({ label: `${value} · USER`, source: "USER" as const, value })),
  ] as const;
}

export function createGenerate() {
  let suite = createSuite();
  let page = 0;
  let reviewing = false;
  let format: Format = "JSON";
  let invalidate: (expired?: boolean) => void = () => {};
  let tick = () => {};

  function leave() {
    invalidate();
    invalidate = () => {};
    tick = () => {};
  }

  function clear() {
    leave();
    format = "JSON";
    suite = createSuite();
    page = 0;
    reviewing = false;
  }

  function render(root: HTMLElement, ui: UI) {
    leave();
    const count = el("span", "", "badge");
    const header = el("div", "", "row");
    header.append(el("h2", "Generate tests"), count);
    root.append(header);
    const selected = () => {
      count.textContent = `${suite.selected.length} of ${caseIds.length}`;
    };
    selected();

    function update() {
      invalidate(true);
      ui.changed();
      selected();
    }
    function pageTo(value: number) {
      page = value;
      ui.refresh();
    }
    if (!reviewing) {
      const size = 4;
      const pages = Math.ceil(caseIds.length / size);
      root.append(
        el(
          "p",
          "Choose cases in the order you want to test them. Review each expectation independently.",
          "muted small",
        ),
      );
      const review = btn(
        "Review selection",
        () => {
          reviewing = true;
          ui.refresh();
        },
        "primary",
      );
      review.disabled = !suite.selected.length;
      for (const id of caseIds.slice(page * size, (page + 1) * size)) {
        const item = catalog[id];
        const card = el("section", "", "card stack");
        const label = el("label", "", "row");
        const checked = el("input");
        checked.type = "checkbox";
        checked.checked = suite.selected.some((row) => row.id === id);
        checked.addEventListener("change", () => {
          suite.select(id, checked.checked);
          review.disabled = !suite.selected.length;
          update();
        });
        label.append(checked, el("strong", item.title));
        card.append(label, el("p", item.action, "muted small"));
        root.append(card);
      }
      const controls = el("div", "", "actions");
      const prev = btn("Previous", () => pageTo(page - 1));
      const next = btn("Next", () => pageTo(page + 1));
      prev.disabled = page === 0;
      next.disabled = page === pages - 1;
      controls.append(prev, el("span", `${page + 1} / ${pages}`), next);
      root.append(controls, review);
      return;
    }

    root.append(
      btn("Edit selection", () => {
        reviewing = false;
        ui.refresh();
      }),
    );
    root.append(
      el(
        "p",
        "FIXTURE is the proposed criterion. Choose USER to record your own requirement. Confirm only after checking the project.",
        "small muted",
      ),
    );
    for (const [index, entry] of suite.selected.entries()) {
      const card = el("section", "", "stack card");
      const item = catalog[entry.id];
      const options = criteria(entry.id);
      const proposal = options.find(
        (option) => option.source === entry.source && option.value === entry.expected,
      );
      const proof = el("p", "", "small muted");
      const status = el("p", "", "small");
      const confirm = btn("", () => {
        suite.confirm(entry.id);
        update();
        sync();
      });
      const current = () => suite.selected.find((row) => row.id === entry.id) ?? entry;
      function sync() {
        const row = current();
        proof.textContent = layers[row.layer];
        status.textContent = `${row.expected ?? "No criterion"} · ${row.source} · ${row.confirmed ? "Confirmed" : "Draft"}`;
        confirm.disabled = !row.expected;
        confirm.textContent = row.confirmed ? "Revoke confirmation" : "Confirm expectation";
      }
      card.append(
        el("h3", `${index + 1}. ${item.title}`),
        el("p", item.action),
        el("p", item.needs, "small muted"),
        choice<Layer>("Evidence layer", Object.keys(layers) as Layer[], entry.layer, (layer) => {
          const row = current();
          suite.edit(row.id, layer, row.expected, row.source);
          update();
          sync();
        }),
        proof,
        choice(
          "Expected",
          options.map((option) => option.label),
          proposal?.label ?? "",
          (label) => {
            const option = options.find((item) => item.label === label);
            if (!option) return;
            suite.edit(entry.id, current().layer, option.value, option.source);
            update();
            sync();
          },
        ),
        status,
        confirm,
      );
      sync();
      root.append(card);
    }
    const box = el("section", "", "stack card");
    const preview = el("div", "", "stack");
    const now = () => Date.now();
    type Ticket = { text: string; at: number; revision: number; epoch: string };
    let active: Ticket | null = null;
    let saving: Ticket | null = null;
    invalidate = (expired = false) => {
      if (active && expired) ui.notify("Preview expired. Review the suite again.");
      active = saving = null;
      preview.replaceChildren();
    };
    const live = (ticket: Ticket) =>
      ticket.epoch === ui.epoch &&
      ticket.revision === ui.revision &&
      now() >= ticket.at &&
      now() - ticket.at < 60_000;
    tick = () => {
      if (active && !live(active)) invalidate(true);
    };
    async function copy(ticket: Ticket) {
      if (active !== ticket) return;
      const current = await ui.checkContext().catch(() => false);
      if (active !== ticket) return;
      if (!current || !live(ticket)) return invalidate(true);
      if (!ui.room(1)) return;
      active = null;
      saving = ticket;
      preview.replaceChildren();
      let code = "COPIED";
      try {
        await ui.copy(ticket.text);
      } catch {
        code = "COPY_DENIED";
      }
      if (saving !== ticket || ui.revision !== ticket.revision || ui.epoch !== ticket.epoch) return;
      saving = null;
      ui.audit(code, "Simulation");
      ui.notify(code === "COPIED" ? "Suite copied" : "Clipboard blocked");
    }
    function open() {
      invalidate();
      if (!ui.room(2)) return;
      const text = suiteArtifact(
        { version: 1, revision: suite.revision, cases: suite.selected },
        format,
      );
      if (!text) return ui.notify("Check the suite and its size before copying.");
      if (!ui.audit("PREVIEWED", "Simulation")) return;
      const ticket = { text, at: now(), revision: ui.revision, epoch: ui.epoch };
      active = ticket;
      const content = el("textarea", "", "wide");
      content.setAttribute("aria-label", "Suite preview");
      content.readOnly = true;
      content.rows = 8;
      content.value = text;
      if (format === "Playwright TypeScript") {
        preview.append(
          el(
            "p",
            "Reusable draft only. Copy JSON separately for the selected cases. Supply your project fixtures.",
            "warning",
          ),
        );
      }
      const actions = el("div", "", "actions");
      actions.append(
        btn("Cancel", () => {
          if (active !== ticket) return;
          invalidate();
          ui.audit("CANCELLED", "Simulation");
        }),
        btn("Confirm copy", () => void copy(ticket), "primary"),
      );
      preview.append(content, actions);
      content.focus();
    }
    box.append(
      el("h3", "Export suite"),
      el(
        "p",
        "Local draft only. Nothing runs or leaves the popup until you copy it.",
        "small muted",
      ),
      choice<Format>("Format", formats, format, (value) => {
        invalidate();
        format = value;
      }),
      btn("Preview suite", open),
      preview,
    );
    root.append(box);
  }
  function historyImpact() {
    const count = suite.selected.length;
    return count
      ? [`Clears ${count} selected test${count === 1 ? "" : "s"} and any confirmed expectations.`]
      : [];
  }
  return { render, clear, leave, tick: () => tick(), historyImpact };
}
