import type { Session, TestSessions } from "../../application/test-sessions";
import type { CopyFormat } from "../../platform/browser/ephemeral-values";
import { btn, el, type UI } from "./ui";

// Scope all actions and the pending write to just this rendering of one card.
export function tokenActions(card: HTMLElement, session: Session, sessions: TestSessions, ui: UI) {
  const revision = ui.revision;
  let active = true;
  const current = () => active && card.isConnected && revision === ui.revision;
  const row = el("div", "", "token-value");
  const masked = "••••••••";
  const value = el("code", masked);
  value.addEventListener("focus", () => {
    if (timer !== undefined) window.getSelection()?.selectAllChildren(value);
  });
  let timer: number | undefined;
  const reveal = btn("Reveal", () => {
    if (timer !== undefined) {
      hide();
      return;
    }
    if (!current() || !ui.room(1)) return;
    const raw = sessions.revealForView(session.id);
    if (raw === undefined) return;
    value.textContent = raw;
    value.tabIndex = 0;
    reveal.textContent = "Hide";
    timer = window.setTimeout(hide, 10_000);
    ui.audit("REVEALED", session.source);
  });
  function hide() {
    window.clearTimeout(timer);
    timer = undefined;
    value.textContent = masked;
    value.removeAttribute("tabindex");
    reveal.textContent = "Reveal";
  }
  window.addEventListener("blur", hide);
  document.addEventListener("visibilitychange", hide);
  row.append(value);
  if (session.source === "Manual") row.append(reveal);

  const actions = el("div", "", "token-copy");
  const raw = btn("Copy token", () => copy("raw"), "primary");
  const bearer = btn("Copy with Bearer", () => copy("bearer"));
  async function copy(format: CopyFormat) {
    if (!current() || raw.disabled || !ui.room(1)) return;
    hide();
    raw.disabled = bearer.disabled = true;
    const ok = await sessions.copyAs(session.id, format, (text) => ui.copy(text));
    if (!current()) return;
    raw.disabled = bearer.disabled = false;
    ui.audit(ok ? "COPY_OK" : "COPY_DENIED", session.source);
    if (ok) ui.notify("Token copied");
    else
      ui.notify(
        session.source === "Manual"
          ? "Clipboard blocked. Reveal and select the value manually."
          : "Clipboard blocked",
      );
  }
  actions.append(raw, bearer);
  card.append(row, actions);
  return () => {
    active = false;
    hide();
    window.removeEventListener("blur", hide);
    document.removeEventListener("visibilitychange", hide);
  };
}
