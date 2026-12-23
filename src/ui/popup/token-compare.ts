import { remainingText } from "../../domain/token-alerts";
import { diffTokens, type TimeChange, type TokenDiff } from "../../domain/token-diff";
import { utc } from "./token-claims";
import { inputMessages, testTokenInput } from "./token-editor";
import { btn, el } from "./ui";

const timeNames = { iat: "Issued at", nbf: "Usable from", exp: "Expires at" };

function timeLine({ field, before, after, delta }: TimeChange) {
  const line = el("li");
  line.append(el("strong", timeNames[field]));
  if (before === null || after === null) {
    const lost = after === null;
    line.append(
      el(
        "p",
        `${before === null ? "Not usable" : utc(before)} → ${lost ? "Not usable" : utc(after ?? 0)}`,
        lost ? "danger" : "",
      ),
    );
    return line;
  }
  const size = remainingText(Math.abs(delta ?? 0))
    .replace(/ left$/, "")
    .replace(/(?<=\S) 0s$/, "");
  line.append(
    el("p", `${utc(before)} → ${utc(after)}`),
    el("p", `${size} ${(delta ?? 0) > 0 ? "later" : "earlier"}`, "small muted"),
  );
  return line;
}

function chips(label: string, sign: "+" | "−", items: string[], cls: string) {
  const row = el("p", `${label} `, cls);
  for (const item of items) row.append(el("code", `${sign} ${item}`, "claim-chip"), " ");
  return row;
}

function drawDiff(root: HTMLElement, diff: TokenDiff) {
  const list = el("ul", "", "diff-list");
  for (const { label, added, removed } of diff.lists) {
    const line = el("li");
    line.append(el("strong", label));
    if (added.length) line.append(chips("Added", "+", added, "good"));
    if (removed.length) line.append(chips("Removed", "−", removed, "danger"));
    list.append(line);
  }
  if (diff.issuer) {
    const line = el("li");
    line.append(
      el("strong", "Issued by"),
      el(
        "p",
        `${diff.issuer.before ?? "Hidden or missing"} → ${diff.issuer.after ?? "Hidden or missing"}`,
      ),
    );
    list.append(line);
  }
  list.append(...diff.times.map(timeLine));
  if (diff.hidden.length) {
    const line = el("li");
    line.append(
      el("strong", "Other changes"),
      el("p", diff.hidden.map(({ name, change }) => `${name} (${change})`).join(", ")),
      el(
        "p",
        "Values are hidden here. Use Show full JWT on each token to read them.",
        "small muted",
      ),
    );
    list.append(line);
  }
  if (diff.identical) root.append(el("p", "Both tokens declare the same claims."));
  else root.append(list);
  if (!diff.lists.length && !diff.identical)
    root.append(
      el(
        "p",
        diff.partial
          ? "No visible change in audience, scopes, roles or permissions. Some entries were hidden because of their format or size."
          : "No change in audience, scopes, roles or permissions.",
      ),
    );
  else if (diff.partial)
    root.append(
      el("p", "Some entries were hidden because of their format or size.", "small warning"),
    );
  root.append(
    el(
      "p",
      "Compared on this computer. Signatures were not checked, and only the server decides what a token may do.",
      "small muted",
    ),
  );
}

/** Draw into an already labelled container. Raw values never reach the page. */
export function compareTokens(root: HTMLElement, before: string, after: string) {
  root.replaceChildren();
  const diff = diffTokens(before, after);
  if (!diff) {
    root.append(
      el(
        "p",
        "Only readable JWTs can be compared. An opaque or encrypted token hides its claims.",
        "warning",
      ),
    );
    return;
  }
  drawDiff(root, diff);
}

/** Two pasted samples. Both fields are cleared as soon as the result is drawn. */
export function compareForm() {
  const details = el("details", "", "token-compare");
  const body = el("div", "", "stack");
  const error = el("p", "", "danger small");
  error.setAttribute("role", "alert");
  const result = el("div", "", "stack");
  result.setAttribute("role", "region");
  result.setAttribute("aria-label", "JWT comparison");
  function field(text: string) {
    const label = el("label", text, "field");
    const input = testTokenInput(() => fail(input, inputMessages.INVALID_CHARACTERS));
    input.oninput = () => {
      error.textContent = "";
    };
    label.append(input);
    return { label, input };
  }
  function fail(input: HTMLInputElement, message: string) {
    error.textContent = message;
    input.focus();
  }
  const before = field("First JWT, for example before sign-in");
  const after = field("Second JWT, for example after sign-in");
  function clean(input: HTMLInputElement) {
    return input.value.trim().replace(/^bearer +/i, "");
  }
  function clear() {
    before.input.value = after.input.value = "";
    error.textContent = "";
    result.replaceChildren();
  }
  const compare = btn(
    "Compare tokens",
    () => {
      const a = clean(before.input);
      const b = clean(after.input);
      if (!a) return fail(before.input, inputMessages.EMPTY_TOKEN);
      if (!b) return fail(after.input, inputMessages.EMPTY_TOKEN);
      clear();
      compareTokens(result, a, b);
      result.scrollIntoView({ block: "nearest" });
    },
    "primary",
  );
  for (const { input } of [before, after])
    input.onkeydown = (event) => {
      if (event.key === "Enter" && !event.isComposing) compare.click();
    };
  body.append(
    el("p", "See which permissions, roles, audiences and times changed.", "small muted"),
    before.label,
    after.label,
    error,
    compare,
    result,
  );
  details.append(el("summary", "Compare two JWTs"), body);
  details.ontoggle = () => {
    if (!details.open) clear();
  };
  return { details, clear };
}
