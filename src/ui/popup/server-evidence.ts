import type { Verdict } from "../../domain/site-scenarios";
import { el } from "./ui";

const choices = [
  {
    label: "No evidence or unclear",
    verdict: "INCONCLUSIVE",
    pending: true,
    note: "A redirect, a screen message or an HTTP status alone can’t tell you what data the server sent.",
  },
  {
    label: "Evidence only after recovery",
    verdict: "INCONCLUSIVE",
    pending: true,
    note: "Evidence from a restored session can’t show what the server sent earlier.",
  },
  {
    label: "Data withheld before recovery",
    verdict: "PASS",
    pending: false,
    note: "Your evidence matches the expected denial for this action only.",
  },
  {
    label: "Data released before recovery",
    verdict: "FAIL",
    pending: false,
    note: "Your evidence differs from the expected denial. Review this action with your QA team.",
  },
] as const;

export function renderServerEvidence(
  root: HTMLElement,
  state: { serverChoice?: number } = {},
  restricted = false,
  changed: (verdict: Verdict) => void = () => {},
) {
  const options = restricted
    ? [
        choices[0],
        { ...choices[2], label: "Data withheld for restricted role" },
        { ...choices[3], label: "Data released to restricted role" },
      ]
    : choices;
  const section = el("section", "", "stack");
  const result = el("div", "", "stack");
  result.setAttribute("role", "status");
  const status = el("strong");
  const note = el("p", "", "small");
  result.append(status, note);
  const details = el("details", "", "detection-help");
  const body = el("div", "", "stack");
  const field = el("label", "Independent QA evidence", "field");
  const select = el("select");
  for (const choice of options) select.add(new Option(choice.label));
  select.selectedIndex = state.serverChoice ?? 0;
  function update() {
    const choice = options[select.selectedIndex] ?? choices[0];
    status.textContent = `Server outcome — ${choice.pending ? "Pending" : choice.label}`;
    note.textContent = choice.note;
    changed(choice.verdict);
  }
  select.onchange = () => {
    state.serverChoice = select.selectedIndex;
    update();
    result.scrollIntoView({ block: "nearest" });
  };
  update();
  field.append(select);
  body.append(
    el(
      "p",
      restricted
        ? "Use this only when the role should be denied access to the data."
        : "Use this only when the server should withhold protected data while the session is invalid.",
      "small",
    ),
    el(
      "p",
      restricted
        ? "Use your team’s QA server report for this action and role. A hidden button alone leaves the outcome pending."
        : "Use a trusted source, such as your QA team’s server report. Record what the server sent for this same action before a valid session was restored.",
      "small",
    ),
    field,
  );
  details.append(el("summary", "Record server evidence (optional)"), body);
  details.ontoggle = () => {
    if (details.open) section.scrollIntoView({ block: "start" });
  };
  section.append(details, result);
  root.append(section);
}
