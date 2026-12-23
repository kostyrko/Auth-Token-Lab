import {
  compare,
  evaluateRefresh,
  examples,
  type Policy,
  type Snapshot,
  snapshot,
} from "../../domain/compare";
import { choice } from "./choices";
import { btn, el, type UI } from "./ui";

function stamp(point: Snapshot) {
  return `#${point.event} · ${new Date(point.timeMs).toISOString().slice(11, 19)} UTC`;
}

function renderDiff(root: HTMLElement, ui: UI, before: Snapshot, after: Snapshot) {
  const diff = compare(before, after);
  if (!diff) return;
  for (const { id, from, to, changed } of diff.services) {
    const card = el("section", "", "card stack");
    card.append(el("h3", ui.services.find((item) => item.id === id)?.name ?? "Previous service"));
    if (!from || !to) {
      card.append(el("p", !from ? "Missing before" : "Missing after", "warning"));
    } else if (!changed.length) {
      card.append(el("p", "No changes", "muted"));
    } else {
      for (const key of changed) {
        const unit = key === "ttl" || key === "expiry" ? " (s)" : "";
        card.append(el("p", `${key}${unit} · ${from[key] ?? "Unknown"} → ${to[key] ?? "Unknown"}`));
      }
    }
    root.append(card);
  }
  if (before.cookie && after.cookie) {
    const show = (point: NonNullable<Snapshot["cookie"]>) =>
      point.present ? `Present · exp ${point.expiry ?? "unknown"}` : "Missing";
    root.append(
      el(
        "p",
        `Demo qa_session · orion.example.test / · ${show(before.cookie)} → ${show(after.cookie)}`,
        diff.cookieChanged ? "card" : "card muted",
      ),
    );
  }
}

export function createCompare() {
  let before: Snapshot | undefined;
  let after: Snapshot | undefined;
  let event = 0;
  let policy: Policy = "None";
  let sample: keyof typeof examples = "B / B";
  let settled = false;

  function clear() {
    before = after = undefined;
    event = 0;
    policy = "None";
    sample = "B / B";
    settled = false;
  }

  function capture(ui: UI, side: "Before" | "After" = before && !after ? "After" : "Before") {
    const current = snapshot(ui.meta(), ui.demo, ++event, Date.now());
    if (side === "Before") {
      before = current;
      after = undefined;
    } else if (before && compare(before, current)) {
      after = current;
    } else {
      clear();
      ui.notify("Session changed. Capture a new Before snapshot.");
    }
  }

  function renderReview(root: HTMLElement) {
    const section = el("section", "", "card stack");
    const result = el("output", "", "stack");
    const check = el("input");
    check.type = "checkbox";
    check.checked = settled;
    const label = el("label", " Grace period ended");
    label.prepend(check);
    function update() {
      const review = evaluateRefresh(policy, sample, settled);
      result.replaceChildren(
        el("strong", `Assignment · ${review.assignment}`),
        el("span", `Web · ${review.web} · TTL ${review.webTtl}`),
        el("span", `Management · ${review.management} · TTL ${review.managementTtl}`),
        el("span", "HTTP · Not observed", "muted"),
      );
    }
    check.onchange = () => {
      settled = check.checked;
      update();
    };
    section.append(
      el("h3", "Refresh exercise · Demo"),
      el(
        "p",
        "Synthetic Web / Management pair starting at A / A. Expect B / B when shared or B / C when independent. Check each TTL against 30 min.",
        "small muted",
      ),
      choice<Policy>("Expected policy", ["None", "Shared B", "Independent"], policy, (value) => {
        policy = value;
        update();
      }),
      choice("Observation", Object.keys(examples) as (keyof typeof examples)[], sample, (value) => {
        sample = value;
        update();
      }),
      label,
      result,
    );
    update();
    root.append(section);
  }

  function render(root: HTMLElement, ui: UI) {
    if (before && (before.demo !== ui.demo || before.epoch !== ui.epoch)) clear();
    const actions = el("div", "", "actions");
    const take = (side: "Before" | "After") =>
      btn(
        `Capture ${side}`,
        () => {
          if (!ui.room(1) || !ui.audit("SNAPSHOT", ui.demo ? "Demo" : "Manual")) return;
          capture(ui, side);
          ui.refresh();
        },
        "primary",
      );
    const next = take("After");
    next.disabled = !before;
    actions.append(take("Before"), next);
    root.append(
      el("h2", "Before / After"),
      el(
        "p",
        "Capture Before, change a session, then capture After. A local change cannot verify a server refresh.",
        "muted small",
      ),
      actions,
    );
    if (before) {
      root.append(el("p", `Before ${stamp(before)} · ${before.services.length} APIs`));
      if (after) {
        root.append(el("p", `After ${stamp(after)} · ${after.services.length} APIs`));
        renderDiff(root, ui, before, after);
      }
    }
    if (ui.demo) renderReview(root);
  }

  function historyImpact() {
    const changes: string[] = [];
    if (before)
      changes.push(after ? "Deletes both comparison snapshots." : "Deletes the Before snapshot.");
    if (policy !== "None" || sample !== "B / B" || settled)
      changes.push("Resets the refresh exercise.");
    return changes;
  }
  return { capture, render, clear, historyImpact };
}
