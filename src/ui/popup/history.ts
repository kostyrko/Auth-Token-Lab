import {
  type HistoryEvent,
  historyLimit,
  historySources,
  SessionHistory,
} from "../../domain/history";
import { btn, el, type Panel, type UI } from "./ui";
import "./history.css";

type HistoryPanel = Panel & Pick<UI, "audit" | "room">;

const activities = new Map<string, string>([
  ["ASSIGNED", "Assign test token"],
  ["INVALID_TOKEN", "Input rejected"],
  ["REMOVED", "Detach service"],
  ["REVEALED", "Reveal token"],
  ["EXPIRING", "Expiry warning"],
  ["COPY_OK", "Copy token"],
  ["COPY_DENIED", "Clipboard blocked"],
  ["COPIED", "Copy preview"],
  ["STALE_ASSIGNMENT", "Assignment context changed"],
  ["STALE_PREVIEW", "Preview expired or changed"],
  ["SNAPSHOT", "Capture snapshot"],
  ["INJECTED", "Change sample"],
  ["RESTORED", "Restore sample"],
  ["RESTORE_CONFLICT", "Sample changed before restore"],
  ["PREVIEWED", "Open preview"],
  ["CANCELLED", "Cancel"],
  ["TIME_EVALUATED", "Check time window"],
  ["PASS", "Expectation met"],
  ["FAIL", "Expectation missed"],
  ["UNASSESSED", "No expectation"],
  ["Denied", "Permission denied"],
  ["Unavailable", "Unsupported page"],
  ["Timeout", "Read timed out"],
  ["Read failed", "Read error"],
  ["Context lost", "Document changed"],
]);

function eventLine(event: HistoryEvent) {
  const row = el("li", "", "history-entry");
  const { source, code, relativeMs, seq } = event;
  const activity =
    activities.get(code) ??
    (source === "APIs"
      ? "API discovery"
      : source === "Export"
        ? "Report rejected"
        : "Simulation step");
  const summary = el("div", "", "row");
  summary.append(el("span", activity), el("code", code));
  row.append(
    summary,
    el("small", `#${seq} · T+${(relativeMs / 1000).toFixed(3)} s · ${source}`, "muted"),
  );
  return row;
}

export function createHistory(onClear: () => void) {
  const log = new SessionHistory(() => performance.now());
  let update: (() => void) | undefined;
  function leave() {
    update = undefined;
  }
  return {
    room: (n) => log.room(n),
    audit(...event: Parameters<UI["audit"]>) {
      const accepted = log.audit(...event);
      if (accepted) update?.();
      return accepted;
    },
    leave,
    clear() {
      log.clear();
      update?.();
      leave();
    },
    render(root: HTMLElement, _ui?: UI) {
      leave();
      const view = el("section", "", "stack");
      const toolbar = el("div", "", "history-tools");
      const filter = el("select");
      filter.setAttribute("aria-label", "Filter by source");
      filter.add(new Option("All sources", ""));
      for (const source of historySources) filter.add(new Option(source, source));
      const count = el("span", "", "badge");
      const prompt = el("div");
      const notice = el("small", "", "warning");
      notice.setAttribute("role", "status");
      const list = el("div", "", "stack");
      const full = el("p", "History full. Clear history to record another attempt.", "warning");
      const clear = btn("Clear history", ask, "danger");
      toolbar.append(filter, count, clear);
      view.append(toolbar, prompt, notice, full, list);
      root.append(view);

      function draw() {
        if (!log.size) {
          prompt.replaceChildren();
          notice.textContent = "";
        }
        count.textContent = `${log.size} / ${historyLimit}`;
        full.hidden = log.room(1);
        clear.disabled = !log.size || prompt.hasChildNodes();
        list.replaceChildren();
        const groups = log.groups(filter.value);
        if (!groups.length)
          list.append(el("p", log.size ? "No matching events" : "No events yet", "muted"));
        for (const group of groups) {
          const first = group[0];
          if (!first) continue;
          const card = el("section", "", "card stack");
          const title =
            first.scope === "Report"
              ? `Attempt ${first.attempt}`
              : `${first.scope} attempt ${first.attempt}`;
          card.setAttribute("aria-label", title);
          const events = el("ol", "", "history-events");
          events.append(...group.map(eventLine));
          card.append(el("strong", title), events);
          list.append(card);
        }
      }

      function ask() {
        if (!log.size || prompt.hasChildNodes() || update !== draw) return;
        notice.textContent = "";
        const size = log.size;
        const question = el("section", "", "card stack");
        const actions = el("div", "", "actions");
        function dismiss() {
          prompt.replaceChildren();
          draw();
          clear.focus();
        }
        const cancel = btn("Cancel", dismiss);
        const confirm = btn(
          "Confirm clear",
          () => {
            if (!question.isConnected || update !== draw) return;
            if (log.size !== size) {
              dismiss();
              notice.textContent = "History changed. Review new entries before clearing.";
              return;
            }
            prompt.replaceChildren();
            log.clear();
            filter.value = "";
            draw();
            filter.focus();
            onClear();
          },
          "danger",
        );
        question.addEventListener("keydown", (event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          event.preventDefault();
          dismiss();
        });
        question.append(
          el("strong", "Clear all history?"),
          el(
            "p",
            "This clears every source and invalidates previews. Token assignments stay in this session.",
            "small muted",
          ),
          actions,
        );
        actions.append(cancel, confirm);
        prompt.append(question);
        clear.disabled = true;
        cancel.focus();
      }
      filter.addEventListener("change", draw);
      update = draw;
      draw();
    },
  } satisfies HistoryPanel;
}
