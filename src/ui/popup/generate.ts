import {
  caseIds,
  catalog,
  createSuite,
  type Layer,
  layers,
  type Selected,
} from "../../domain/suite";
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

  function clear() {
    suite = createSuite();
    page = 0;
    reviewing = false;
  }

  function render(root: HTMLElement, ui: UI) {
    const count = el("span", "", "badge");
    const header = el("div", "", "row");
    header.append(el("h2", "Generate tests"), count);
    root.append(header);
    const selected = () => {
      count.textContent = `${suite.selected.length} of ${caseIds.length}`;
    };
    selected();

    function update() {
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
  }
  return { render, clear };
}
