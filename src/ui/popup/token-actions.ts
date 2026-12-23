import type { TestSessions } from "../../application/test-sessions";
import type { TokenFacts } from "../../domain/token-summary";
import type { CopyFormat } from "../../platform/browser/ephemeral-values";
import { accessView } from "./access";
import { claimsExplorer, timeProblems } from "./claims-explorer";
import { fullClaims } from "./full-claims";
import { timeClaims } from "./token-claims";
import { btn, el, type UI } from "./ui";

// Current and recent cards can both be open, even for the same token.
let cardSequence = 0;

// Scope all actions and the pending write to just this rendering of one card.
export function tokenActions(
  card: HTMLElement,
  session: { id: string; source: "Manual" | "Demo" | "Captured" | "Site" },
  sessions: Pick<TestSessions, "revealForView" | "copyAs">,
  ui: UI,
  facts: TokenFacts,
  view: "tokens" | "inspect" | "site" = "tokens",
  staleMessage = "Page unavailable. Reopen the extension before copying.",
) {
  const cardId = ++cardSequence;
  const revision = ui.revision;
  let active = true;
  const current = () =>
    active && card.isConnected && (view === "inspect" || revision === ui.revision);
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
    full?.hide();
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
    full?.hide();
    ui.notify("");
    raw.disabled = bearer.disabled = true;
    if (view === "site" && (!(await ui.checkContext().catch(() => false)) || !current())) {
      raw.disabled = bearer.disabled = false;
      if (current()) ui.notify(staleMessage);
      return;
    }
    const ok = await sessions.copyAs(session.id, format, (text) => ui.copy(text));
    if (!current()) return;
    raw.disabled = bearer.disabled = false;
    ui.audit(ok ? "COPY_OK" : "COPY_DENIED", session.source);
    if (ok) ui.notify(format === "raw" ? "Copied token only" : "Copied with Bearer prefix");
    else
      ui.notify(
        session.source !== "Demo"
          ? "Clipboard blocked. Reveal and select the value manually."
          : "Clipboard blocked",
      );
  }
  const hint = el(
    "p",
    "Choose Copy token if the field adds Bearer. Copy with Bearer adds the prefix for you.",
    "small muted",
  );
  hint.id = `copy-format-hint-${cardId}`;
  raw.setAttribute("aria-describedby", hint.id);
  bearer.setAttribute("aria-describedby", hint.id);
  actions.append(raw, bearer);
  card.append(row, actions, hint);
  const known = facts.kind === "JWT" ? sessions.revealForView(session.id) : undefined;
  const problems = known && timeProblems(known);
  if (problems) card.append(problems);
  const details = el("details", "", "access");
  const content = el("div");
  const full =
    facts.kind === "JWT" && session.source !== "Demo"
      ? fullClaims(cardId, () => {
          if (!current() || !details.open) return;
          hide();
          return sessions.revealForView(session.id);
        })
      : undefined;
  function display() {
    full?.hide();
    content.replaceChildren();
    if (!current() || !details.open) return;
    const token = sessions.revealForView(session.id);
    if (token) content.append(accessView(token));
    if (view === "site" && facts.parseStatus === "UNVERIFIED") content.append(timeClaims(facts));
    if (token) content.append(claimsExplorer(token));
    if (token && full) content.append(full.section);
    if (view === "site") details.scrollIntoView({ block: "start" });
  }
  if (facts.kind === "JWT") {
    const label = el("summary", view === "site" ? "JWT claims" : "Permissions & metadata");
    label.title = "Decode selected JWT fields locally. A server may enforce different permissions.";
    details.append(label, content);
    details.ontoggle = display;
    card.append(details);
    details.open = view === "inspect";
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
    full?.hide();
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
