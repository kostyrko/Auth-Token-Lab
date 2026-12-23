import type { Target } from "../../platform/chrome/gate";
import { previewEntry } from "../../platform/chrome/missing-entry";
import { renderServerEvidence } from "./server-evidence";
import { btn, el } from "./ui";

function outcome(label: string, placeholder: string) {
  const field = el("label", label, "field");
  const select = el("select");
  select.add(new Option(placeholder, ""));
  for (const text of [
    "Asked to sign in",
    "Session recovered",
    "Protected action still works",
    "Error shown",
  ])
    select.add(new Option(text));
  field.append(select);
  return { field, select };
}

// These fixed choices are the only state that can survive a sign-in redirect.
export type Observation = {
  expected: string;
  observed: string;
  recorded: boolean;
  serverChoice?: number;
};

export function renderMissingEntry(
  root: HTMLElement,
  target: Target,
  isCurrent: () => boolean,
  remember: (result?: Observation) => void,
) {
  const card = el("section", "", "card stack");
  root.append(card);
  const current = () => card.isConnected && isCurrent();
  const storage = el("label", "Storage type", "field");
  const store = el("select");
  store.add(new Option("Session storage", "session"));
  store.add(new Option("Local storage", "local"));
  storage.append(store);
  const name = el("label", "Entry name", "field");
  const key = el("input");
  key.autocomplete = "off";
  key.spellcheck = false;
  key.autocapitalize = "off";
  key.placeholder = "Exact key name from your QA team";
  name.append(key);
  const expected = outcome("Expected result", "No expectation set");
  const preview = btn("Preview", check, "primary");
  preview.disabled = true;
  key.oninput = () => {
    preview.disabled = !key.value.trim();
    status.textContent = "";
  };
  const status = el("p", "", "small");
  status.setAttribute("role", "status");
  function showForm() {
    status.textContent = "";
    card.replaceChildren(
      el("h2", "Test a missing entry"),
      el("strong", target.site ?? "Original tab"),
      el(
        "p",
        "Use an authorized QA site. Try a protected action first, then enter the key name only. Never paste the value.",
        "small muted",
      ),
      storage,
      name,
      expected.field,
      preview,
      status,
    );
  }
  showForm();

  function restart() {
    remember();
    showForm();
    key.focus();
  }

  async function check() {
    if (!preview.isConnected || preview.disabled) return;
    const type = store.value === "local" ? "local" : "session";
    const text = type === "local" ? "Local storage" : "Session storage";
    const entry = key.value;
    key.disabled = store.disabled = preview.disabled = true;
    status.textContent = "Checking the entry…";
    const snapshot = await previewEntry(target, type, entry, current);
    key.disabled = store.disabled = preview.disabled = false;
    if (!card.isConnected) return;
    if (!snapshot || !current()) {
      status.textContent = "Couldn’t check this page. Reopen the extension on your QA site.";
      return;
    }
    const heading = el("h2", snapshot.present ? "Entry present" : "Entry missing");
    heading.tabIndex = -1;
    card.replaceChildren(
      heading,
      el("strong", snapshot.origin),
      el("p", text),
      el("code", JSON.stringify(entry)),
      el(
        "p",
        type === "local"
          ? "Other tabs on this site share local storage."
          : "Session storage applies to this site in the original tab.",
        "small",
      ),
    );
    if (!snapshot.present) {
      card.append(
        el("p", "No change needed. Check the name and storage type."),
        btn("Back", restart),
      );
    } else {
      const cancel = btn("Cancel", () => {
        snapshot.cancel();
        restart();
      });
      const remove = btn(
        "Remove entry",
        async () => {
          if (!remove.isConnected || remove.disabled) return;
          remove.disabled = cancel.disabled = true;
          status.textContent = "Removing the entry…";
          const result = await snapshot.remove();
          if (!card.isConnected) return;
          if (result === "removed") {
            const result = { expected: expected.select.value, observed: "", recorded: false };
            remember(result);
            card.replaceChildren();
            renderObservation(card, result, {
              label: `${snapshot.origin} · ${text} · ${JSON.stringify(entry)}`,
              restart,
            });
            return;
          }
          card.replaceChildren(status, btn("Back", restart));
          status.textContent =
            result === "stale"
              ? "Preview expired or changed. Nothing was removed. Preview again."
              : "Couldn’t confirm removal. Check the entry again before continuing.";
        },
        "danger",
      );
      const actions = el("div", "", "actions");
      actions.append(cancel, remove);
      status.textContent = "";
      card.append(
        el(
          "p",
          "Removing this entry may sign you out. The extension cannot undo this change.",
          "warning",
        ),
        el(
          "p",
          "Confirm within 30 seconds. We check the name only. A change to the value on this page can go undetected.",
          "small muted",
        ),
        actions,
        status,
      );
    }
    heading.focus();
  }
}

export function renderObservation(
  root: HTMLElement,
  result: Observation,
  connected?: { label: string; restart: () => void },
) {
  const heading = el("h2", "Entry removed", "good");
  heading.tabIndex = -1;
  const instructions = el(
    "p",
    connected
      ? "Try the same protected action on the QA site. Return here and record what happened."
      : "The original page disconnected. You can still record what happened. Reopen the toolbar on the site to start a new check.",
  );
  const status = el("p", "Behavior check pending.", "small");
  status.setAttribute("role", "status");
  status.tabIndex = -1;
  const observed = outcome("Observed result", "Choose what happened");
  observed.select.value = result.observed;
  function showResult() {
    const comparison = !result.expected
      ? "No expectation set."
      : result.expected === result.observed
        ? "Matches the expected result."
        : "Differs from the expected result.";
    status.textContent = `Observed — ${result.observed}. ${comparison}`;
    instructions.textContent = connected
      ? "Result recorded"
      : "Result recorded. The original page disconnected.";
    observed.field.remove();
    save.remove();
  }
  const save = btn(
    "Record result",
    () => {
      if (!result.observed) return;
      result.recorded = true;
      showResult();
      status.focus();
    },
    "primary",
  );
  save.disabled = !result.observed;
  observed.select.onchange = () => {
    result.observed = observed.select.value;
    save.disabled = !result.observed;
  };
  root.append(heading);
  if (connected) root.append(el("p", connected.label, "small muted"));
  root.append(
    instructions,
    el("p", `Expected — ${result.expected || "No expectation set"}`),
    status,
    observed.field,
    save,
  );
  renderServerEvidence(root, result);
  root.append(
    el("p", "The result lasts only in this view. Sign in again if needed.", "small muted"),
  );
  if (connected) root.append(btn("Start another check", connected.restart, "quiet"));
  if (result.recorded) showResult();
  heading.focus();
}
