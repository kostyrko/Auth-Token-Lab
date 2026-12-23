import { overall, type Scenario, scenarios, type Verdict } from "../../domain/site-scenarios";
import type { CheckResult } from "../../platform/chrome/read";
import { renderServerEvidence } from "./server-evidence";
import type { createServices } from "./services";
import { btn, el, type Panel, preferredApi, type Service } from "./ui";
import "./site-checks.css";

/** What an API was sent during one round. Known only while token reading is on. */
export type TokenEvidence = { group: number; expired: boolean };
type Reading = { service: Service; observation: CheckResult; token?: TokenEvidence };
type Round = { started: number; ended: number; readings: Reading[] };

const usesTwoApis = ({ name }: Scenario) =>
  name === "Shared sessions" || name === "Inconsistent authorization";
const usesRole = ({ name }: Scenario) =>
  name === "Access denied" || name === "Inconsistent authorization";

function selectField(label: string, options: string[]) {
  const field = el("label", label, "field");
  const select = el("select");
  select.setAttribute("aria-label", label);
  for (const option of options) select.add(new Option(option));
  field.append(select);
  return { field, select };
}

const appResults = [
  "Action completed",
  "Asked to sign in",
  "Access denied",
  "Control unavailable",
  "Error or timeout",
];

const verdictClass = { PASS: "good", FAIL: "danger", INCONCLUSIVE: "warning" };

function scenarioGuide(check: Scenario) {
  const details = el("details", "", "scenario-guide");
  const body = el("dl");
  const list = (items: string[]) => {
    const node = el("ul");
    node.append(...items.map((item) => el("li", item)));
    return node;
  };
  const rows: [string, string | HTMLElement][] = [
    ["What it can find", check.finds],
    ["What you need", list(check.needs)],
    ["Test condition", check.change],
    ["Expected behavior", check.expected],
    ["PASS", check.pass],
    ["FAIL", check.fail],
    ["INCONCLUSIVE", check.unclear],
    ["What to verify", check.verify],
    ["Evidence to keep", list(check.evidence)],
    ["Afterwards", check.restore],
  ];
  for (const [term, value] of rows) {
    const text = el("dd");
    text.append(value);
    body.append(el("dt", term), text);
  }
  details.append(el("summary", "How to run and judge this check"), body);
  return details;
}

type Assessment = { observed: string; app: Verdict; server: Verdict };

function reviewAction(
  root: HTMLElement,
  expected: string,
  api: string | undefined,
  restricted: boolean,
  changed: () => void,
) {
  const result: Assessment = { observed: "", app: "INCONCLUSIVE", server: "INCONCLUSIVE" };
  const section = el("section", "", "check-assessment stack");
  if (api) {
    section.append(el("h3", api));
    section.setAttribute("aria-label", api);
  }
  const observed = selectField("Observed app behavior", ["Choose what you saw", ...appResults]);
  const assessment = el("p", "", "small");
  assessment.setAttribute("role", "status");
  observed.select.onchange = () => {
    const chosen = observed.select.selectedIndex > 0;
    result.observed = chosen ? observed.select.value : "";
    result.app =
      !chosen || !expected ? "INCONCLUSIVE" : observed.select.value === expected ? "PASS" : "FAIL";
    assessment.textContent = {
      INCONCLUSIVE: "",
      PASS: "The screen matched your expectation.",
      FAIL: "The screen differed from your expectation.",
    }[result.app];
    changed();
  };
  if (expected) section.append(el("p", `Expected app behavior · ${expected}`, "small muted"));
  section.append(observed.field, assessment);
  renderServerEvidence(section, {}, restricted, (verdict) => {
    result.server = verdict;
    changed();
  });
  root.append(section);
  return result;
}

function explain(check: Scenario, app: Verdict, server: Verdict) {
  if (server === "FAIL") return check.fail;
  if (app === "FAIL")
    return server === "PASS"
      ? "The server protected the data, but the screen didn’t behave as planned."
      : "The screen didn’t behave as planned. Record server evidence to learn whether data stayed protected.";
  if (server === "INCONCLUSIVE")
    return "Record server evidence to reach a result. The browser alone can’t show what the server allowed.";
  return app === "PASS"
    ? check.pass
    : "Set an expected behavior before the comparison, then choose what you saw.";
}

function verdictLine(term: string, verdict: Verdict) {
  const line = el("p", "", "row");
  line.append(term, el("strong", verdict, verdictClass[verdict]));
  return line;
}

// Tokens are compared inside the worker. Only "same" or "new" reaches this view.
function tokenFindings(before: Round, after: Round) {
  const findings: { text: string; review?: boolean }[] = [];
  for (const [index, first] of before.readings.entries()) {
    const second = after.readings[index];
    if (!first.token || !second?.token) continue;
    const { name } = first.service;
    findings.push(
      first.token.group === second.token.group
        ? { text: `${name} was sent the same token before and after.` }
        : {
            text: `${name} was sent a new token after the change. The app probably renewed the session.`,
          },
    );
    const { statuses, limited, count } = second.observation;
    if (second.token.expired && !limited && count === 1 && /^2\d\d$/.test(`${statuses[0]}`))
      findings.push({
        text: `${name} answered HTTP ${statuses[0]} to a token whose expiry time has passed on this computer. Check the server clock and its decision with your team.`,
        review: true,
      });
  }
  const [first, second] = after.readings;
  if (first?.token && second?.token)
    findings.push({
      text:
        first.token.group === second.token.group
          ? "Both APIs were sent the same token."
          : "The two APIs were sent different tokens, so they may follow different sessions.",
    });
  return findings;
}

const codes = ({ observation: { count, statuses } }: Reading) =>
  `${count} request${count === 1 ? "" : "s"}${
    statuses.length
      ? `, ${statuses.map((code) => (code ? `HTTP ${code}` : "no code")).join(", ")}`
      : ""
  }`;

function statusLine({ service, observation }: Reading) {
  const { count, statuses, limited } = observation;
  const row = el("div", "", "check-status");
  row.append(el("strong", service.name));
  if (!count) {
    row.append(
      el(
        "p",
        "No new requests visible. The browser may have used cached data or the app may have made no call.",
        "small",
      ),
    );
    return row;
  }
  row.append(
    el("span", `${count} request${count === 1 ? "" : "s"}`, "small muted"),
    el("p", statuses.map((code) => (code ? `HTTP ${code}` : "Status unavailable")).join(" → ")),
  );
  if (limited)
    row.append(el("p", "Partial results. Some requests or codes may be missing.", "small warning"));
  return row;
}

function roundView(name: string, round: Round) {
  const box = el("section", "", "check-round stack");
  const header = el("div", "", "row");
  const time = new Date(round.started).toISOString().slice(11, 19);
  header.append(el("h3", name), el("span", `Started ${time} UTC`, "small muted"));
  box.append(header, ...round.readings.map(statusLine));
  return box;
}

const stamp = (time: number) =>
  `${new Date(time).toISOString().slice(0, 19).replace("T", " ")} UTC`;
const combine = (verdicts: Verdict[]): Verdict =>
  verdicts.includes("FAIL")
    ? "FAIL"
    : verdicts.length && verdicts.every((verdict) => verdict === "PASS")
      ? "PASS"
      : "INCONCLUSIVE";

function describeComparison(first: Reading, second: Reading) {
  const before = first.observation;
  const after = second.observation;
  if (
    before.limited ||
    after.limited ||
    before.count !== 1 ||
    after.count !== 1 ||
    first.service.confidence === "Candidate"
  )
    return "Inconclusive. Check for background calls, missing status codes or several services under one label.";
  const from = before.statuses[0];
  const to = after.statuses[0];
  if (!from || !to) return "Inconclusive. No comparable HTTP codes.";
  return from === to
    ? `Both observations show HTTP ${to}.`
    : `The observed status changed from HTTP ${from} to HTTP ${to}.`;
}

// The linked window is the lifetime of a check. Nothing is sent to the site,
// recorded in a simulation or carried over to a replacement document.
export function createSiteChecks(
  services: Pick<ReturnType<typeof createServices>, "target" | "observe">,
  tokenEvidence: (api: Service, since: number) => Promise<TokenEvidence | undefined> = async () =>
    undefined,
): Panel {
  return {
    clear() {},
    render(root, ui) {
      const target = services.target();
      const bar = el("div", "", "row");
      bar.append(
        el("h2", "QA site checks"),
        btn("Back to tokens", () => ui.go("Tokens"), "quiet"),
      );
      const card = el("section", "", "card stack site-check");
      root.append(bar, card);
      if (!target) {
        card.append(
          el("h3", "The original page disconnected"),
          el(
            "p",
            "The browser observations were cleared. Reopen the extension on the QA page to start again. A redirect alone cannot confirm a server decision.",
          ),
        );
        renderServerEvidence(card);
        return;
      }

      const apis = ui.services.filter((s) => s.source === "Detected");
      const labels = apis.map((api, i) =>
        apis.some((other) => other.id !== api.id && api.name === other.name)
          ? `${api.name} (#${i + 1})`
          : api.name,
      );
      const choose = selectField(
        "Check",
        scenarios.map((c) => c.name),
      );
      const first = selectField("API", labels);
      const second = selectField("Second API", labels);
      const deadline = el("input");
      deadline.type = "datetime-local";
      deadline.step = "1";
      const schedule = el("label", "Planned deadline (local time, optional)", "field");
      schedule.append(deadline);
      // Start with the API the tester was already working on.
      const preferred = preferredApi(ui, apis);
      if (preferred) first.select.selectedIndex = apis.indexOf(preferred);
      if (apis.length > 1) second.select.selectedIndex = first.select.selectedIndex ? 0 : 1;
      const inputs = el("div", "", "stack");
      const stage = el("section", "", "stack");
      const intro = el("p", "", "small");
      const warning = el("p", "", "small warning");
      const start = btn("Start baseline", () => void measure("start"), "primary");
      const open = btn("Open Storage", () => ui.go("Storage"), "primary");
      const header = el("div", "", "row");
      header.append(
        el("strong", target.site ?? "Original page"),
        el("span", "Real QA site", "badge"),
      );
      card.append(header, inputs, stage);
      let baseline: Round | undefined;
      let expected: HTMLSelectElement[] = [];
      let started = 0;
      let busy = false;

      const selectedCheck = () => scenarios[choose.select.selectedIndex] ?? scenarios[0];
      function selection() {
        const firstApi = apis[first.select.selectedIndex];
        const secondApi = apis[second.select.selectedIndex];
        if (!firstApi) return [];
        if (!usesTwoApis(selectedCheck())) return [firstApi];
        return secondApi && firstApi.id !== secondApi.id ? [firstApi, secondApi] : [];
      }
      function setup() {
        baseline = undefined;
        expected = [];
        started = 0;
        const check = selectedCheck();
        const shared = usesTwoApis(check);
        const storage = check.name === "Missing storage entry";
        const selected = selection();
        intro.textContent = check.risk;
        inputs.replaceChildren(choose.field, intro);
        stage.replaceChildren();
        if (storage) {
          stage.append(
            el("p", check.change, "warning"),
            el("p", check.verify, "small"),
            open,
            scenarioGuide(check),
          );
          return;
        }
        if (apis.length) inputs.append(first.field);
        if (shared && apis.length > 1) inputs.append(second.field);
        if (
          check.name === "Session expiry" ||
          check.name === "Cookie lifetime" ||
          check.name === "Session recovery"
        )
          inputs.append(schedule);
        else deadline.value = "";
        start.disabled = !selected.length;
        warning.textContent = !apis.length
          ? "No APIs detected. Use a feature on the original page, then go back to Tokens and choose Refresh APIs."
          : !selected.length
            ? "Choose two different detected APIs. If one is missing, use that feature and refresh the API list."
            : selected.some((api) => api.confidence === "Candidate")
              ? "A candidate group may include several services. Confirm the action with your team."
              : "";
        if (warning.textContent) inputs.append(warning);
        stage.append(
          el(
            "p",
            "First, confirm the normal behavior. Then compare the same action under your QA test condition.",
          ),
          start,
          scenarioGuide(check),
          el(
            "p",
            "Use a test account. Keep the page open and each step under five minutes. Changing views clears these results.",
            "small muted",
          ),
        );
      }
      function newCheck() {
        const button = btn("Start over", () => {
          setup();
          choose.select.focus();
        });
        return button;
      }
      function announce(label: string) {
        const h = el("h3", label);
        h.tabIndex = -1;
        stage.replaceChildren(h);
        return () => {
          h.focus({ preventScroll: true });
          h.scrollIntoView({ block: "start" });
        };
      }
      async function measure(action: "start" | "finish") {
        if (busy || !card.isConnected) return;
        if (deadline.isConnected && !deadline.reportValidity()) return;
        const selected = selection();
        if (!selected.length) return;
        busy = true;
        if (action === "start") started = Date.now();
        const check = selectedCheck();
        inputs.replaceChildren(
          el("h2", check.name),
          el("p", selected.map((s) => s.name).join(" + "), "small muted"),
        );
        const progress = el("p", "Checking the original page…");
        progress.setAttribute("role", "status");
        stage.replaceChildren(progress);
        const readings: Reading[] = [];
        for (const service of selected) {
          const observation = await services
            .observe({ action, id: service.id })
            .catch(() => undefined);
          if (!card.isConnected) return;
          if (!observation || observation.state !== (action === "start" ? "started" : "finished")) {
            busy = false;
            const focus = announce("Check unavailable");
            stage.append(
              el(
                "p",
                "The API list changed, the five-minute limit elapsed or the page could not be read. Go back to Tokens, refresh APIs and confirm the target. No conclusion was recorded.",
              ),
            );
            focus();
            return;
          }
          const token =
            action === "finish"
              ? await tokenEvidence(service, started).catch(() => undefined)
              : undefined;
          if (!card.isConnected) return;
          readings.push({ service, observation, ...(token ? { token } : {}) });
        }
        busy = false;
        if (action === "start") {
          const focus = announce(baseline ? "Repeat the action now" : "Try the normal action now");
          stage.append(
            el(
              "p",
              selected.length === 2
                ? "Use each selected service once on the original page. Wait for both actions to finish, then return here."
                : "Use the selected feature once on the original page. Wait for the action to finish, then return here.",
            ),
            btn(
              baseline ? "Check result" : "Check baseline",
              () => void measure("finish"),
              "primary",
            ),
            el(
              "p",
              "Only new requests in this group are counted. The extension sends no requests and never reads response bodies.",
              "small muted",
            ),
            newCheck(),
          );
          focus();
          return;
        }

        const round = { started, ended: Date.now(), readings };
        if (!baseline) {
          const focus = announce("Baseline · Normal behavior");
          stage.append(roundView("Before", round));
          if (readings.every((row) => row.observation.count)) {
            baseline = round;
            stage.append(el("p", check.change));
            if (deadline.value)
              stage.append(
                el("p", `Planned deadline · ${new Date(deadline.value).toLocaleString()}`, "small"),
              );
            expected = selected.map((service) => {
              const label =
                selected.length === 1
                  ? "Expected app behavior"
                  : `Expected app behavior · ${service.name}`;
              const choice = selectField(label, ["No expectation set", ...appResults]);
              stage.append(choice.field);
              return choice.select;
            });
            stage.append(btn("Start comparison", () => void measure("start"), "primary"));
          } else {
            stage.append(
              el(
                "p",
                "Repeat the baseline when every chosen API is active. Check that you selected the right services.",
                "warning",
              ),
              btn("Retry baseline", () => void measure("start"), "primary"),
            );
          }
          stage.append(newCheck());
          focus();
          return;
        }

        const focus = announce("Browser observations");
        stage.append(roundView("Before", baseline), roundView("After", round));
        if (deadline.value) {
          const time = new Date(deadline.value);
          const spans = baseline.ended < time.getTime() && round.started >= time.getTime();
          stage.append(
            el(
              "p",
              spans
                ? "The measurements were on opposite sides of the planned deadline."
                : "Timing inconclusive. Finish the baseline before the planned deadline and start the comparison after it.",
              spans ? "small" : "small warning",
            ),
            el(
              "p",
              `Planned deadline · ${time.toISOString().replace("T", " ").slice(0, 19)} UTC. Only your device clock was checked.`,
              "small muted",
            ),
          );
        }
        for (const [index, before] of baseline.readings.entries()) {
          const after = readings[index];
          if (!after || after.service.id !== before.service.id) continue;
          stage.append(el("p", `${before.service.name} · ${describeComparison(before, after)}`));
        }
        stage.append(
          el(
            "p",
            "Up to 10 codes per API, ordered by request start. Background calls may be included.",
            "small muted",
          ),
        );
        const findings = tokenFindings(baseline, round);
        if (findings.length)
          stage.append(
            el("h3", "Token evidence"),
            ...findings.map(({ text, review }) => el("p", text, review ? "warning" : "small")),
          );
        stage.append(el("h3", "What to verify"), el("p", check.verify));
        const before = baseline;
        const assessments: Assessment[] = [];
        const verdicts = el("section", "", "check-verdict stack");
        verdicts.setAttribute("aria-label", "Result of this check");
        const appVerdict = () => combine(assessments.map((item) => item.app));
        const serverVerdict = () => combine(assessments.map((item) => item.server));
        function showVerdict() {
          const [app, server] = [appVerdict(), serverVerdict()];
          const result = overall(app, server);
          verdicts.replaceChildren(
            el("h3", "Result of this check"),
            verdictLine("App behavior", app),
            verdictLine("Server protection", server),
            verdictLine("Overall", result),
            el("p", explain(check, app, server), "small muted"),
          );
        }
        for (const [index, api] of selected.entries()) {
          const choice = expected[index];
          assessments.push(
            reviewAction(
              stage,
              choice?.selectedIndex ? choice.value : "",
              selected.length > 1 ? api.name : undefined,
              usesRole(check),
              showVerdict,
            ),
          );
        }
        showVerdict();
        // Fixed labels, times and codes only. API names can identify a customer or product.
        const summary = () =>
          [
            "Auth Token Lab · QA site check",
            `Check: ${check.name}`,
            `Before: ${stamp(before.started)} · After: ${stamp(round.started)}`,
            ...before.readings.flatMap((reading, index) => {
              const after = round.readings[index];
              const item = assessments[index];
              if (!after || !item) return [];
              const choice = expected[index];
              return [
                `API ${index + 1}: ${codes(reading)} -> ${codes(after)}`,
                `Expected on screen: ${choice?.selectedIndex ? choice.value : "Not set"} · Observed: ${item.observed || "Not recorded"}`,
                ...(reading.token && after.token
                  ? [
                      `Token: ${reading.token.group === after.token.group ? "same" : "new"} after the change`,
                    ]
                  : []),
              ];
            }),
            `App behavior: ${appVerdict()}`,
            `Server protection: ${serverVerdict()}`,
            `Overall: ${overall(appVerdict(), serverVerdict())}`,
          ].join("\n");
        stage.append(
          verdicts,
          btn("Copy result summary", async () => {
            if (!ui.room(1)) return;
            const ok = await ui.copy(summary()).then(
              () => true,
              () => false,
            );
            ui.audit(ok ? "COPIED" : "COPY_DENIED", "Export");
            ui.notify(
              ok
                ? "Copied. The summary has no site address, API names or tokens."
                : "Clipboard blocked. Write the result down before leaving this view.",
            );
          }),
          el("p", `Afterwards · ${check.restore}`, "small"),
          el(
            "p",
            "Keep a separate note of the result. Leaving this view clears it.",
            "small muted",
          ),
          newCheck(),
        );
        focus();
      }
      for (const field of [choose, first, second])
        field.select.onchange = () => {
          if (field === choose) deadline.value = "";
          setup();
          field.select.focus({ preventScroll: true });
        };
      setup();
    },
  };
}
