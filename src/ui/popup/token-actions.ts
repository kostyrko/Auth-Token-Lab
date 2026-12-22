import type { Session, TestSessions } from "../../application/test-sessions";
import type { TokenFacts } from "../../domain/token-summary";
import type { CopyFormat } from "../../platform/browser/ephemeral-values";
import { accessView } from "./access";
import { btn, el, type UI } from "./ui";

// Scope all actions and the pending write to just this rendering of one card.
export function tokenActions(
  card: HTMLElement,
  session: Pick<Session, "id" | "source">,
  sessions: Pick<TestSessions, "revealForView" | "copyAs">,
  ui: UI,
  facts: TokenFacts,
  inspect = false,
) {
  const revision = ui.revision;
  let active = true;
  const current = () => active && card.isConnected && (inspect || revision === ui.revision);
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
  reveal.title = "Show the test token for 10 seconds. Leaving the view hides it sooner.";
  row.append(value, reveal);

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
  raw.title = "Copy the value alone for a field that supplies its own Bearer prefix.";
  bearer.title = "Copy the value with one Bearer prefix.";
  actions.append(raw, bearer);
  card.append(row, actions);
  const details = el("details", "", "access");
  const content = el("div");
  function display() {
    content.replaceChildren();
    if (!current() || !details.open) return;
    const token = sessions.revealForView(session.id);
    if (token) content.append(accessView(token));
  }
  if (facts.kind === "JWT") {
    const label = el("summary", "Permissions & metadata");
    label.title = "Decode selected JWT fields locally. A server may enforce different permissions.";
    details.append(label, content);
    details.ontoggle = display;
    card.append(details);
    details.open = inspect;
  } else if (facts.kind === "JWE" || facts.kind === "Opaque") {
    card.append(
      el(
        "p",
        facts.kind === "JWE"
          ? "This token is encrypted. The lab cannot read its claims or decrypt it."
          : "This value has no readable JWT payload. Permissions and expiry cannot be inferred.",
        "small muted",
      ),
    );
  }
  function conceal() {
    hide();
    details.open = false;
    content.replaceChildren();
  }
  window.addEventListener("blur", conceal);
  document.addEventListener("visibilitychange", conceal);
  return () => {
    active = false;
    details.ontoggle = null;
    conceal();
    window.removeEventListener("blur", conceal);
    document.removeEventListener("visibilitychange", conceal);
  };
}
