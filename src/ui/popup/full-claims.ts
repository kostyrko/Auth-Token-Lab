import { revealJwtJson } from "../../domain/token-summary";
import { btn, el } from "./ui";

// Format validated JSON without recursively serializing objects or rounding numbers.
// Bound the indentation cost for deeply nested claims and expose direction overrides.
function displayJson(text: string) {
  let depth = 0;
  const newline = () => `\n${"  ".repeat(Math.min(depth, 12))}`;
  return text
    .replace(/"(?:\\.|[^"\\])*"|\{\}|\[\]|[{}[\],:]|\s+/g, (part) => {
      if (part.startsWith('"') || part === "{}" || part === "[]") return part;
      if (part === ":") return ": ";
      if (part === ",") return `,${newline()}`;
      if (part === "{" || part === "[") {
        depth++;
        return part + newline();
      }
      if (part === "}" || part === "]") {
        depth--;
        return newline() + part;
      }
      return "";
    })
    .replace(
      /[\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g,
      (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
}

export function fullClaims(cardId: number, read: () => string | undefined) {
  const section = el("section", "", "full-claims stack");
  const warning = el(
    "p",
    "The full header and payload may contain personal data. Check who can see your screen. They hide after 30 seconds.",
    "small warning",
  );
  warning.id = `full-jwt-warning-${cardId}`;
  const toggle = btn("Show full JWT", show);
  toggle.setAttribute("aria-describedby", warning.id);
  const output = el("div", "", "stack");
  output.id = `full-jwt-content-${cardId}`;
  toggle.setAttribute("aria-controls", output.id);
  let timer: number | undefined;

  function hide() {
    window.clearTimeout(timer);
    timer = undefined;
    for (const pre of output.querySelectorAll("pre")) pre.textContent = "";
    output.replaceChildren();
    output.hidden = true;
    toggle.textContent = "Show full JWT";
    toggle.setAttribute("aria-expanded", "false");
  }

  function show() {
    if (!toggle.isConnected) return;
    if (!output.hidden) return hide();
    const token = read();
    if (!token) return;
    const jwt = revealJwtJson(token);
    if (!jwt) {
      output.append(
        el("p", "Couldn’t decode the JWT header and payload. Check the test sample.", "warning"),
      );
    } else {
      output.append(
        el("p", "Decoded locally. Signature and access have not been verified.", "small muted"),
      );
      for (const [label, json] of [
        ["JWT header", jwt.header],
        ["JWT payload", jwt.payload],
      ] as const) {
        const pre = el("pre", displayJson(json));
        pre.setAttribute("aria-label", label);
        pre.tabIndex = 0;
        output.append(el("h3", label), pre);
      }
    }
    toggle.textContent = "Hide full JWT";
    toggle.setAttribute("aria-expanded", "true");
    output.hidden = false;
    toggle.scrollIntoView({ block: "start" });
    timer = window.setTimeout(() => {
      if (output.contains(document.activeElement)) toggle.focus({ preventScroll: true });
      hide();
    }, 30_000);
  }
  section.append(warning, toggle, output);
  hide();
  return { section, hide };
}
