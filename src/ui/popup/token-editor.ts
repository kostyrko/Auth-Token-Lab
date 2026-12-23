import type { TestSessions } from "../../application/test-sessions";
import type { InputError } from "../../platform/browser/ephemeral-values";
import { btn, el, type UI } from "./ui";

type EditorError = InputError | "SELECT_SERVICE" | "UNKNOWN_SESSION" | "History full";
export const inputMessages: Record<EditorError, string> = {
  EMPTY_TOKEN: "Paste a test token first.",
  INVALID_CHARACTERS: "Use one line without spaces inside the token.",
  MULTIPLE_PREFIXES: "Keep at most one Bearer prefix.",
  TOKEN_TOO_LONG: "The sample exceeds the 16 KiB limit.",
  SELECT_SERVICE: "Select at least one API for this token.",
  UNKNOWN_SESSION: "The selected session is no longer available.",
  "History full": "Clear history before assigning another token.",
};

export function testTokenInput(onInvalid: () => void) {
  const input = el("input");
  input.type = "password";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.autocapitalize = "off";
  input.placeholder = "Value or Bearer + value";
  // A password control would silently strip line breaks on paste.
  input.addEventListener("paste", (event) => {
    if (/[\r\n]/.test(event.clipboardData?.getData("text/plain") ?? "")) {
      event.preventDefault();
      onInvalid();
    }
  });
  input.addEventListener("drop", (event) => event.preventDefault());
  return input;
}

export function tokenEditor(
  root: HTMLElement,
  ui: UI,
  selected: string | null,
  sessions: TestSessions,
  done: (id: string | null) => void,
) {
  const panel = el("section", "", "card stack");
  const targets = el("fieldset", "", "stack");
  targets.tabIndex = -1;
  const current = sessions.list();
  const title = el("h3", "Which APIs should use this token?");
  title.id = "assignment-title";
  targets.setAttribute("aria-labelledby", title.id);
  const info = el(
    "p",
    "Choose at least one API, then add a test token. Assigning a token won’t change site requests.",
    "small muted",
  );
  panel.append(title, info);
  const selectionError = el("p", "", "danger small");
  selectionError.id = "assignment-error";
  selectionError.setAttribute("role", "alert");
  selectionError.hidden = true;
  targets.append(selectionError);
  const choices = ui.services.map((service) => {
    const row = el("label", "", "row");
    const box = el("input");
    box.type = "checkbox";
    box.checked = service.id === selected;
    const owner = current.find((item) => item.services.includes(service.id));
    row.append(box, el("span", service.name));
    if (owner) row.append(el("span", owner.id, "badge"));
    targets.append(row);
    return { box, service, owner };
  });
  const checked = () => choices.filter(({ box }) => box.checked);
  const initial = choices.find(({ service }) => service.id === selected);
  const original = initial?.owner;
  let firstControl: HTMLElement = targets;
  if (initial && original && original.services.length > 1) {
    const scope = el("div", "", "actions");
    const setScope = (all: boolean) => {
      if (targets.disabled) return;
      for (const { box, service, owner } of choices)
        box.checked = all ? owner === original : service.id === selected;
      review();
    };
    firstControl = btn(`Only ${initial.service.name}`, () => setScope(false));
    scope.append(
      firstControl,
      btn(`All services using ${original.id}`, () => setScope(true)),
    );
    panel.append(scope);
  }
  panel.append(targets);
  const existing = el("select");
  existing.add(new Option("New test token", ""));
  for (const item of current) existing.add(new Option(`Session ${item.id}`, item.id));
  if (current.length) {
    const picker = el("label", "Use existing session", "field");
    picker.append(existing);
    panel.append(picker);
  }

  const label = el("label", "Test token", "field");
  const input = testTokenInput(() => fail("INVALID_CHARACTERS"));
  label.append(input);
  const errors = el("p", "", "danger small");
  errors.setAttribute("role", "alert");
  errors.hidden = true;
  const demo = sessions.nextDemoSample;
  const sample = btn(`Use sample ${demo.id}`, () => {
    if (input.readOnly) return;
    input.value = demo.value;
    sample.setAttribute("aria-pressed", "true");
    errors.hidden = true;
    review();
  });
  sample.setAttribute("aria-pressed", "false");
  function resetSample() {
    sample.setAttribute("aria-pressed", "false");
    errors.hidden = true;
  }
  input.addEventListener("input", () => {
    const changedSample = usingSample();
    resetSample();
    if (changedSample) review();
  });
  const usingSample = () => ui.demo && sample.getAttribute("aria-pressed") === "true";
  const fail = (code: EditorError) => {
    if (code === "SELECT_SERVICE") {
      selectionError.hidden = false;
      selectionError.textContent = inputMessages[code];
      targets.setAttribute("aria-describedby", selectionError.id);
      targets.focus({ preventScroll: true });
      panel.scrollIntoView({ block: "start" });
      return;
    }
    input.value = "";
    resetSample();
    errors.hidden = false;
    errors.textContent = inputMessages[code];
    ui.audit("INVALID_TOKEN", "Manual");
    if (existing.value) existing.focus();
    else input.focus();
  };
  let active = true;
  const cancel = () => {
    if (!active) return;
    input.value = "";
    ui.audit("CANCELLED", "Manual");
    done(null);
  };
  const submit = btn(
    "Assign",
    async () => {
      if (!active || submit.disabled) return;
      if (!ui.room(1)) return fail("History full");
      const chosen = checked();
      const ids = chosen.map(({ service }) => service.id);
      if (!ids.length) return fail("SELECT_SERVICE");
      const revision = ui.revision;
      const epoch = ui.epoch;
      submit.disabled = true;
      input.readOnly = true;
      targets.disabled = existing.disabled = true;
      const valid = await ui.checkContext().catch(() => false);
      if (!active) return;
      if (
        !valid ||
        epoch !== ui.epoch ||
        revision !== ui.revision ||
        ids.some((id) => !ui.services.some((service) => service.id === id))
      ) {
        input.value = "";
        ui.audit("STALE_ASSIGNMENT", "Manual");
        done(null);
        ui.notify("Reassign required");
        return;
      }
      submit.disabled = false;
      input.readOnly = false;
      targets.disabled = existing.disabled = false;
      if (!ui.room(1)) return fail("History full");
      const result = existing.value
        ? sessions.assign(existing.value, ids)
        : usingSample()
          ? sessions.createDemoSample(ids, Date.now() / 1000)
          : sessions.create(input.value, ids);
      input.value = "";
      if ("error" in result) return fail(result.error);
      ui.changed();
      ui.audit("ASSIGNED", "Manual");
      done(result.id);
      const name = chosen.length === 1 ? chosen[0]?.service.name : undefined;
      let message = name
        ? `${name} now uses Session ${result.id}.`
        : `${chosen.length} APIs now use Session ${result.id}.`;
      if (ui.demo && name) {
        const others = choices.filter(({ box }) => !box.checked).map(({ service }) => service.name);
        if (others.length === 2) message += ` ${others.join(" and ")} are unchanged.`;
      }
      ui.notify(message);
    },
    "primary",
  );
  const summary = el("p", "", "small muted");
  summary.setAttribute("aria-live", "polite");
  function review() {
    const next = existing.value;
    const chosen = checked();
    if (chosen.length) {
      selectionError.hidden = true;
      selectionError.textContent = "";
      targets.removeAttribute("aria-describedby");
    }
    const replacing = chosen.some(({ owner }) => owner && owner.id !== next);
    submit.textContent = replacing ? "Replace assignment" : "Assign";
    const destination = next || (usingSample() ? `Sample ${demo.id} · 30 min` : "New");
    summary.textContent = chosen
      .map(
        ({ service, owner }) => `${service.name} · ${owner?.id ?? "Unassigned"} → ${destination}`,
      )
      .join(" / ");
    label.hidden = sample.hidden = !!next;
  }
  targets.addEventListener("change", review);
  existing.addEventListener("change", () => {
    input.value = "";
    resetSample();
    review();
  });
  review();
  const actions = el("div", "", "actions");
  actions.append(submit, btn("Cancel", cancel));
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
    if (event.key === "Enter" && event.target === input) submit.click();
  });
  panel.append(label);
  if (ui.demo) panel.append(sample);
  panel.append(summary, errors, actions);
  root.append(panel);
  firstControl.focus({ preventScroll: true });
  panel.scrollIntoView({ block: "start" });
  return () => {
    active = false;
    input.value = "";
    panel.remove();
  };
}
