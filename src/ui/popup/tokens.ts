import { TestSessions } from "../../application/test-sessions";
import { ExpiryAlerts, remainingText } from "../../domain/token-alerts";
import { inspectTime } from "../../domain/token-summary";
import { tokenActions } from "./token-actions";
import { appendClaims, description } from "./token-claims";
import { tokenClock } from "./token-clock";
import "./tokens.css";
import { tokenEditor } from "./token-editor";
import { btn, type DemoChange, el, type Panel, type Summary, type UI } from "./ui";

export type TokenPanel = Panel & {
  testSessions: () => TestSessions;
  summaries: () => Summary[];
  prepareDemo: () => void;
  prune: (ids: string[]) => void;
  applyDemo: (change: DemoChange) => void;
};

export function createTokens(): TokenPanel {
  let sessions = new TestSessions();
  let seeded = false;
  let closeEditor: (() => void) | undefined;
  let closeActions: (() => void) | undefined;
  let selectedToken: string | null = null;
  const clocks = new Map<string, ReturnType<typeof tokenClock>>();
  const alerts = new ExpiryAlerts();
  let context: UI | undefined;

  function tick() {
    if (!context) return;
    const now = Date.now() / 1000;
    const records = sessions.list();
    alerts.prune(records.map((item) => item.id));
    for (const record of records) {
      const result = inspectTime(sessions.describe(record.id), now);
      const alert = alerts.update(
        record.id,
        result.remaining,
        context.alertLead,
        context.finalLead,
      );
      clocks.get(record.id)?.(result, alert.warning);
      if (alert.crossed && context.room(1)) {
        context.audit("EXPIRING", record.source);
        context.notify(
          alert.crossed === "final"
            ? `Session ${record.id} expires in ${remainingText(result.remaining).replace(" left", "")}`
            : `Session ${record.id} is expiring soon`,
        );
      }
    }
  }

  function leave() {
    closeEditor?.();
    closeEditor = undefined;
    closeActions?.();
    closeActions = undefined;
    clocks.clear();
  }

  function prepareDemo() {
    if (seeded) return;
    seeded = true;
    sessions.seedDemo(Date.now() / 1000);
  }

  return {
    testSessions: () => sessions,
    prepareDemo,
    tick,
    render(root, ui) {
      leave();
      context = ui;
      if (ui.demo) prepareDemo();
      const selected = ui.selected;
      ui.selected = null;
      function edit(target: string | null) {
        leave();
        ui.notify("");
        root.replaceChildren();
        closeEditor = tokenEditor(root, ui, target, sessions, (id) => {
          if (id) selectedToken = id;
          leave();
          ui.refresh();
          if (!id) {
            document.querySelector<HTMLButtonElement>(".session-toolbar .primary")?.focus();
            return;
          }
          const updated = document.querySelector<HTMLButtonElement>(
            ".token-card .token-selector[aria-expanded=true]",
          );
          updated?.focus({ preventScroll: true });
          updated?.closest(".token-card")?.scrollIntoView({ block: "start" });
        });
      }
      const blocked = ui.assignmentBlock?.();
      const add = btn("Add token", () => edit(null), "primary");
      add.disabled = !ui.services.length || !!blocked;
      const current = sessions.list();
      if (!current.some((token) => token.id === selectedToken))
        selectedToken = current[0]?.id ?? null;
      const toolbar = el("div", "", "session-toolbar actions");
      if (ui.services.length) {
        toolbar.append(
          btn(`${ui.services.length} ${ui.services.length === 1 ? "API" : "APIs"}`, () => {
            document.querySelector<HTMLElement>("#api-list")?.focus();
          }),
        );
        if (current.length > 1) {
          const picker = el("select");
          picker.setAttribute("aria-label", "Active test session");
          for (const session of current)
            picker.add(
              new Option(
                `${current.length} tokens · ${session.id}`,
                session.id,
                false,
                session.id === selectedToken,
              ),
            );
          picker.onchange = () => {
            selectedToken = picker.value;
            ui.refresh();
            document.querySelector<HTMLSelectElement>(".session-toolbar select")?.focus();
          };
          toolbar.append(picker);
        } else toolbar.append(el("span", current.length ? "1 token" : "0 tokens", "muted"));
      }
      const inspect = btn(
        "Inspect token",
        () => ui.go("Inspect"),
        ui.services.length ? "inspect-btn" : "inspect-btn primary",
      );
      inspect.title = "Read a test token locally without linking it to any API.";
      add.title =
        blocked ||
        (ui.services.length
          ? "Paste a test token and link it to selected APIs."
          : "Add a service alias first, or use Inspect token without an API.");
      toolbar.append(inspect, add);
      if (!ui.services.length) {
        const empty = el("section", "", "stack card empty");
        empty.append(
          el("h2", "No test sessions"),
          el(
            "p",
            "Inspect a test token now, or add a service below to link a token to an API.",
            "muted",
          ),
          toolbar,
        );
        root.append(empty);
      } else root.append(toolbar);
      for (const session of current) {
        const card = el("section", "", "card stack token-card");
        const services = ui.services.filter((s) => session.services.includes(s.id));
        const title = `Session ${session.id}`;
        card.setAttribute("aria-label", title);
        const expanded = selectedToken === session.id;
        const facts = sessions.describe(session.id);
        const header = el("div", "", "row");
        const select = btn(
          title,
          () => {
            if (expanded) return;
            selectedToken = session.id;
            ui.refresh();
            document.querySelector<HTMLButtonElement>(".token-card [aria-expanded=true]")?.focus();
          },
          "token-selector",
        );
        select.setAttribute("aria-expanded", String(expanded));
        header.append(select, el("span", session.source, "badge"));
        if (services.length > 1) header.append(el("span", "Shared", "badge"));
        card.append(
          header,
          el("p", services.map((service) => service.name).join(" + "), "token-services"),
          description(facts),
        );
        clocks.set(session.id, tokenClock(card, session.id, facts));
        root.append(card);
        if (!expanded) continue;
        closeActions = tokenActions(card, session, sessions, ui, facts);
        appendClaims(card, facts, ui.expectedTtl);
        card.append(
          btn("Simulate", () => {
            if (!card.isConnected) return;
            if (session.services.length > 20) {
              ui.notify("Select up to 20 services for simulation");
              return;
            }
            const targets = session.services.map((_, i) => i + 1);
            const dates = facts.kind === "Malformed" ? {} : facts.dates;
            ui.simulate({ tokenId: session.id, targets, ...dates });
          }),
        );
        const links = el("details");
        links.append(
          el("summary", session.services.length > 1 ? `Used by · Shared ${session.id}` : "Used by"),
        );
        for (const service of services) {
          const actions = el("div", "", "actions");
          const change = btn(`Change ${service.name}`, () => edit(service.id));
          change.disabled = !!blocked;
          if (blocked) change.title = blocked;
          actions.append(
            change,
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
      }
      tick();
      if (!blocked && selected && ui.services.some((s) => s.id === selected)) edit(selected);
    },
    leave,
    summaries: () =>
      sessions.list().map(({ id, services }) => {
        const facts = sessions.describe(id);
        const { status, declaredTtl } = inspectTime(facts, Date.now() / 1000);
        const result: Summary = { id, services, kind: facts.kind, status, ...facts.dates };
        if (declaredTtl !== null) result.ttl = declaredTtl;
        return result;
      }),
    clear() {
      leave();
      sessions.clear();
      sessions = new TestSessions();
      context = undefined;
      alerts.clear();
      selectedToken = null;
      seeded = false;
    },
    prune(ids) {
      leave();
      sessions.prune(ids);
    },
    applyDemo(change) {
      if (seeded && change.tokenId) sessions.updateDemo(change.tokenId, change.kind, change.exp);
    },
  };
}
