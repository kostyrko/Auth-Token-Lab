import {
  type ClaimRow,
  claimGroups,
  listClaims,
  type TimeState,
  timeIssues,
} from "../../domain/claim-guide";
import { localTime, utc } from "./token-claims";
import { el } from "./ui";

const states: Record<TimeState, { label: string; cls: string }> = {
  ok: { label: "", cls: "" },
  expired: { label: "Passed", cls: "danger" },
  future: { label: "Not reached yet", cls: "warning" },
  invalid: { label: "Invalid", cls: "danger" },
};

function claimLine(row: ClaimRow) {
  const item = el("li", "", "claim-row");
  const head = el("div", "", "row");
  head.append(el("strong", row.title), el("code", row.name, "claim-chip"));
  item.append(head, el("p", row.meaning, "small muted"));
  if (row.seconds !== undefined)
    item.append(el("p", `${localTime(row.seconds)} · ${utc(row.seconds)}`, "small"));
  else if (row.value !== null)
    item.append(
      el(
        "p",
        row.group === "Access" ? `${row.value}. See the values above.` : row.value,
        row.state === "invalid" ? "small danger" : "small",
      ),
    );
  else
    item.append(
      el(
        "p",
        row.group === "Personal"
          ? "Value hidden. It may identify a person."
          : row.group === "Access" || row.title === "Issued by"
            ? "See the values above, or choose Show full JWT."
            : "Value hidden. Choose Show full JWT to read it.",
        "small muted",
      ),
    );
  const state = row.state && states[row.state];
  if (state?.label) item.append(el("span", state.label, `small ${state.cls}`));
  return item;
}

/** Search every claim by name, meaning or group. Text values stay hidden here. */
export function claimsExplorer(raw: string) {
  const details = el("details", "", "claims-explorer");
  const rows = listClaims(raw, Date.now() / 1000);
  if (!rows) return details;
  details.append(el("summary", `Search and explain all claims (${rows.length})`));
  const tools = el("div", "", "claims-tools");
  const search = el("input");
  search.type = "search";
  search.placeholder = "Search, for example role";
  search.setAttribute("aria-label", "Search claims");
  search.autocomplete = "off";
  search.spellcheck = false;
  const group = el("select");
  group.setAttribute("aria-label", "Filter claims by group");
  group.add(new Option("All groups", ""));
  for (const name of claimGroups)
    if (rows.some((row) => row.group === name)) group.add(new Option(name, name));
  tools.append(search, group);
  const count = el("p", "", "small muted");
  count.setAttribute("role", "status");
  const list = el("ul", "", "claims-found");
  function draw() {
    const text = search.value.trim().toLowerCase();
    const found = (rows ?? []).filter(
      (row) =>
        (!group.value || row.group === group.value) &&
        `${row.name} ${row.title} ${row.meaning} ${row.group}`.toLowerCase().includes(text),
    );
    list.replaceChildren(...found.map(claimLine));
    count.textContent = found.length
      ? `Showing ${found.length} of ${rows?.length ?? 0} claims`
      : "No claim matches. A missing claim can be the defect. Check what your team expects.";
  }
  search.oninput = group.onchange = draw;
  // Escape clears the search first. It must not close the whole view.
  search.onkeydown = (event) => {
    if (event.key !== "Escape" || !search.value) return;
    event.preventDefault();
    event.stopPropagation();
    search.value = "";
    draw();
  };
  draw();
  details.append(tools, count, list);
  return details;
}

/** Visible without opening anything, because these often are the defect. */
export function timeProblems(raw: string) {
  const issues = timeIssues(raw);
  if (!issues.length) return;
  const box = el("ul", "", "time-issues small");
  box.setAttribute("aria-label", "Time field checks");
  for (const { field, level, text } of issues) {
    const line = el("li", "", level === "problem" ? "warning" : "muted");
    line.append(el("code", field), ` ${text}`);
    box.append(line);
  }
  return box;
}
