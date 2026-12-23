import {
  httpOutcomes,
  type Outcome,
  type Preset,
  projectReport,
  type Report,
  type TimeInput,
  timeOutcomes,
} from "../../contracts/report";
import { fixtureExpectation, maxOffset, relativeClock } from "../../domain/simulation";
import { isTime } from "../../domain/time";
import { httpPresets, renderHttpEvents } from "./http-simulation";
import { outcomeLabels, simulationSummary } from "./simulation-summary";
import { utc } from "./token-claims";
import { btn, el, type Panel, type SimulationSeed, type UI } from "./ui";
import "./simulator.css";

function field(label: string, node: HTMLElement) {
  const box = el("label", "", "field");
  box.append(el("span", label), node);
  return box;
}

function choice(
  name: string,
  choices: [string, string][],
  current: string,
  changed: (value: string) => void,
) {
  const select = el("select");
  for (const [value, label] of choices) select.add(new Option(label, value));
  select.value = current;
  select.addEventListener("change", () => changed(select.value));
  return field(name, select);
}

function fixture(missing = false): TimeInput {
  return { nbfSec: 5, expSec: missing ? null : 60, atSec: 0 };
}

function clockGuide() {
  const guide = el("details", "", "sim-guide");
  const terms = el("dl");
  for (const [claim, meaning] of [
    ["iat", "When the token was issued. This is the usual test start (T0)."],
    ["nbf", "The earliest time the token may be used. The window opens here."],
    ["exp", "When the token expires. The window closes here."],
  ] as const) {
    terms.append(el("dt", claim), el("dd", meaning));
  }
  guide.append(
    el("summary", "What do iat, nbf and exp mean?"),
    terms,
    el(
      "p",
      "If the window opens at 5 s and closes at 60 s, T+59 is inside the window. At T+60 the token has expired.",
    ),
    el(
      "p",
      "Only the test clock moves. The original token and its expiry stay unchanged.",
      "muted",
    ),
  );
  return guide;
}

type Simulator = Panel & { seed: (seed: SimulationSeed) => void; latest: () => Report | null };
type Draft = { expectation: string; report: Report | null };
export function createSimulator(remember: (report: Report) => void): Simulator {
  let mode: "TIME" | "HTTP" = "TIME";
  const drafts: Record<Report["scenario"]["kind"], Draft> = {
    TIME: { expectation: "fixture", report: null },
    HTTP: { expectation: "fixture", report: null },
  };
  let preset: Preset = "DENIED_401";
  let clock = "fixture";
  let subject = "Practice clock · 60 s";
  let exampleToken = false;
  let input = fixture();
  let targetCount = 2;
  let source = "";
  let start: number | undefined;
  let original: { exp?: number } | null = null;
  let live: HTMLElement | null = null;
  let attempt = 0;
  let lastRun: Report | null = null;
  let preview = false;
  let blocked = false;

  function tick() {
    if (!live || !original) return;
    const expires = original.exp;
    const seconds =
      expires === undefined ? null : Math.max(0, Math.round(expires * 1000) - Date.now()) / 1000;
    const remaining =
      seconds === null
        ? "Expiry unknown"
        : seconds === 0
          ? "Expired"
          : seconds < 1
            ? "<1 s left"
            : `${Math.floor(seconds)} s left`;
    live.textContent = `Original token · ${remaining}`;
  }
  function resetClock(clockId: string) {
    mode = "TIME";
    clock = clockId;
    exampleToken = false;
    subject =
      clock === "fixture"
        ? "Practice clock · 60 s"
        : clock === "missing"
          ? "Practice clock · No expiry"
          : "Custom clock";
    input = fixture(clock === "missing");
    targetCount = 2;
    source = "";
    start = undefined;
    blocked = false;
    original = null;
    live = null;
    drafts.TIME = { expectation: clock === "fixture" ? "fixture" : "", report: null };
    preview = false;
  }
  function seed(data: SimulationSeed) {
    mode = "TIME";
    if (data.example && exampleToken && data.iat === start) return;
    resetClock("session");
    const value = relativeClock(data, Date.now() / 1000);
    targetCount = data.targets.length;
    if (!value.ok || !targetCount || targetCount > 20) {
      blocked = true;
      source = "Choose a preset. This session has no supported time window.";
      return;
    }
    input = value.input;
    start = value.start;
    exampleToken = Boolean(data.example);
    subject = exampleToken
      ? "Example token"
      : data.tokenId
        ? `Session ${data.tokenId} · copied times`
        : "Inspected token";
    if (input.expSec !== null && value.basis === "iat") {
      const seconds = input.expSec;
      subject += seconds > 60 && seconds % 60 === 0 ? ` · ${seconds / 60} min` : ` · ${seconds} s`;
    }
    source =
      value.basis === "iat"
        ? "Token issued (iat)"
        : value.basis === "entry time"
          ? "When you started this simulation"
          : input.nbfSec === 0
            ? "Window opens (nbf)"
            : "Token expires (exp)";
    if (data.tokenId) {
      original = {};
      if (data.exp !== undefined) original.exp = data.exp;
    }
  }

  function run(ui: UI, after: HTMLElement, output: HTMLElement) {
    if (!after.isConnected) return;
    const { expectation } = drafts[mode];
    const oracle = mode === "TIME" ? fixtureExpectation(input) : httpPresets[preset].expected;
    const expected = expectation === "fixture" ? oracle : expectation || null;
    const result = projectReport(
      {
        version: 1,
        kind: mode,
        targets: mode === "TIME" ? Array.from({ length: targetCount }, (_, i) => i + 1) : [1],
        input: mode === "TIME" ? input : { preset },
        expected,
        expectedSource: expected === null ? "NONE" : expectation === "fixture" ? "FIXTURE" : "USER",
      },
      attempt + 1,
    );
    if (!result.ok) {
      edit(ui, output);
      ui.notify(
        attempt === 10000
          ? "Attempt limit reached. Clear session."
          : result.code === "INVALID_WINDOW"
            ? "Invalid time window"
            : result.code,
      );
      return;
    }
    const next = result.value;
    if (!ui.room(next.events.length + 2)) {
      edit(ui, output);
      ui.notify("History full. Clear history to run another check.");
      return;
    }
    ui.changed();
    attempt = next.attempt;
    lastRun = next;
    drafts[mode].report = next;
    for (const event of [...next.events, next.outcome, next.verdict])
      ui.audit(event, "Simulation", attempt);
    remember(next);
    renderResult(after, output, next, true);
  }

  function edit(ui: UI, output: HTMLElement) {
    drafts[mode].report = null;
    output.remove();
    preview = false;
    ui.changed();
  }

  function render(root: HTMLElement, ui: UI) {
    const body = el("div", "", "stack simulation");
    const tabs = el("div", "", "sim-fields");
    for (const kind of ["TIME", "HTTP"] as const) {
      const tab = btn(
        kind === "TIME" ? "Time" : "HTTP",
        () => {
          if (mode === kind) return;
          mode = kind;
          preview = false;
          ui.refresh();
          root.querySelector<HTMLButtonElement>(".sim-fields button[aria-pressed=true]")?.focus();
        },
        mode === kind ? "primary" : "",
      );
      tab.setAttribute("aria-pressed", String(mode === kind));
      tabs.append(tab);
    }
    const card = el("section", "", "stack card");
    const result = el("section", "", "stack");
    body.append(tabs, card);
    root.append(body);
    live = null;
    if (mode === "HTTP") renderHttp(card, result, ui);
    else renderTime(card, result, ui);
    card.append(el("p", "Server response not observed", "muted small"));
  }
  function renderHttp(card: HTMLElement, result: HTMLElement, ui: UI) {
    const options: [string, string][] = Object.entries(httpPresets).map(([id, item]) => [
      id,
      item.name,
    ]);
    const runSequence = btn("Run sequence", () => run(ui, runSequence, result), "primary");
    const description = el("p", httpPresets[preset].description);
    const expected = expectationField(ui, result, httpOutcomes, true);
    card.append(
      choice("HTTP scenario", options, preset, (next) => {
        if (!Object.hasOwn(httpPresets, next)) return;
        preset = next as Preset;
        description.textContent = httpPresets[preset].description;
        drafts.HTTP.expectation = "fixture";
        const select = expected.querySelector("select");
        if (select) select.value = "fixture";
        edit(ui, result);
      }),
      el("p", "Simulation · Target 1 · No network calls", "small muted"),
      description,
      expected,
      runSequence,
    );
    if (drafts.HTTP.report) renderResult(runSequence, result, drafts.HTTP.report);
  }
  function expectationField(
    ui: UI,
    result: HTMLElement,
    values: readonly Outcome[],
    allowFixture: boolean,
  ) {
    const options: [string, string][] = [
      ["", "No expectation"],
      ...values.map((item): [string, string] => [
        item,
        item === "IN_WINDOW" ? "Inside time window" : outcomeLabels[item],
      ]),
    ];
    if (allowFixture) options.unshift(["fixture", "Use example"]);
    return choice("Expected outcome", options, drafts[mode].expectation, (value) => {
      drafts[mode].expectation = value;
      edit(ui, result);
    });
  }
  function renderTime(card: HTMLElement, result: HTMLElement, ui: UI) {
    const controls = el("div", "", "sim-fields");
    const sessions = ui.meta().summaries;
    const options: [string, string][] = [
      ["fixture", "60 seconds"],
      ["missing", "No expiration"],
      ["custom", "Custom window"],
    ];
    for (const [index, session] of sessions.entries())
      options.push([`session-${index}`, `Session ${session.id} · ${session.kind}`]);
    if (clock === "session")
      options.push(["session", blocked ? "Choose a preset" : "Copied window"]);

    controls.append(
      choice("Clock", options, clock, (next) => {
        const session = sessions.find((_, index) => next === `session-${index}`);
        if (session) {
          const data: SimulationSeed = {
            tokenId: session.id,
            targets: session.services.map((_, i) => i + 1),
          };
          for (const key of ["iat", "nbf", "exp"] as const)
            if (session[key] !== undefined) data[key] = session[key];
          seed(data);
        } else resetClock(next);
        ui.changed();
        ui.refresh();
        document.querySelector<HTMLSelectElement>(".simulation select")?.focus();
      }),
    );
    card.append(controls);
    if (blocked) {
      card.append(el("p", source, "warning"));
      return;
    }
    controls.append(expectationField(ui, result, timeOutcomes, clock === "fixture"));
    const guide = el("div", "", "sim-origin");
    const example = el("p", "T+60 means 60 seconds after the test starts.", "small");
    example.id = "sim-offset-help";
    const targets = `${targetCount} target${targetCount === 1 ? "" : "s"}`;
    const heading = el("div", "", "row");
    heading.append(el("strong", subject), el("span", targets, "small muted"));
    guide.append(heading);
    if (start !== undefined) {
      guide.append(
        el("p", `Test start (T0) · ${source}`, "small muted"),
        el("p", utc(start), "small muted"),
      );
    }
    guide.append(example, clockGuide());
    card.append(guide);

    const error = el("p", "", "danger small");
    error.id = "sim-error";
    error.setAttribute("role", "alert");
    error.hidden = true;
    const fields = new Map<keyof TimeInput, HTMLInputElement>();
    const steps = el("div", "", "stack");
    function validate() {
      const { nbfSec, expSec } = input;
      let message = "";
      for (const [key, node] of fields) {
        const value = input[key];
        const invalid = value !== null && (!isTime(value) || value > maxOffset);
        const reversed = key === "expSec" && nbfSec !== null && expSec !== null && nbfSec >= expSec;
        if (invalid || reversed) {
          node.setAttribute("aria-invalid", "true");
          node.setAttribute("aria-errormessage", error.id);
          message ||= invalid
            ? `Enter a time from 0 to ${maxOffset} seconds with up to 3 decimal places.`
            : `Expiry is at ${expSec} s. Choose an expiry later than the start at ${nbfSec} s.`;
        } else {
          node.removeAttribute("aria-invalid");
          node.removeAttribute("aria-errormessage");
        }
      }
      error.hidden = !message;
      error.textContent = message;
      return !message;
    }

    function offset(name: string, key: keyof TimeInput) {
      const node = el("input");
      fields.set(key, node);
      node.type = "number";
      node.min = "0";
      node.max = String(maxOffset);
      node.step = "0.001";
      node.placeholder = "Absent";
      node.setAttribute(
        "aria-describedby",
        key === "atSec" ? "sim-offset-help" : "sim-window-help",
      );
      const current = input[key];
      if (current !== null && Number.isFinite(current)) node.value = String(current);
      node.addEventListener("input", () => {
        const value =
          node.value === "" && !node.validity.badInput && key !== "atSec"
            ? null
            : node.valueAsNumber;
        if (key === "atSec") input.atSec = value ?? Number.NaN;
        else input[key] = value;
        edit(ui, result);
        if (key !== "atSec") steps.replaceChildren();
        else markInstant();
        if (!error.hidden) validate();
      });
      return field(name, node);
    }
    if (clock === "custom") {
      const dates = el("div", "", "sim-fields");
      dates.append(offset("nbf (s)", "nbfSec"), offset("exp (s)", "expSec"));
      const help = el(
        "p",
        "Set the start (nbf) and expiry (exp) in seconds after T0. Leave either blank to omit it.",
        "small muted",
      );
      help.id = "sim-window-help";
      card.append(dates, help);
    }
    const actions = el("div", "", "sim-now");
    actions.append(
      offset("T+ seconds", "atSec"),
      btn(
        "Evaluate",
        () => {
          if (!validate()) {
            error.scrollIntoView({ block: "nearest" });
            return;
          }
          showSteps();
          run(ui, actions, result);
        },
        "primary",
      ),
      btn("Reset", () => {
        move(0);
        edit(ui, result);
      }),
    );
    card.append(error, actions, steps);
    function markInstant() {
      for (const step of steps.querySelectorAll<HTMLButtonElement>("button[data-at]"))
        step.setAttribute("aria-pressed", String(Number(step.dataset.at) === input.atSec));
    }
    function move(time: number) {
      input.atSec = time;
      const node = fields.get("atSec");
      if (node) node.value = String(time);
      markInstant();
      if (!error.hidden) validate();
    }
    function boundary(kind: "nbf" | "exp", time: number | null) {
      if (time === null || !Number.isFinite(time)) {
        steps.append(
          el(
            "p",
            kind === "nbf" ? "No start time (nbf) provided" : "No expiry (exp) provided",
            "muted small",
          ),
        );
        return;
      }
      const row = el("div", "", "sim-steps");
      const caption = el(
        "strong",
        `${kind === "nbf" ? "Window opens" : "Token expires"} (${kind}) · T+${time} s`,
      );
      caption.id = `sim-${kind}-time`;
      row.append(caption);
      for (const delta of [-1, 0, 1]) {
        const next = (Math.round(time * 1000) + delta * 1000) / 1000;
        const name = delta === 0 ? `At ${kind}` : `${kind} ${delta < 0 ? "−" : "+"} 1s`;
        const step = btn(name, () => {
          move(next);
          run(ui, row, result);
        });
        step.dataset.at = String(next);
        step.disabled = next < 0 || next > maxOffset;
        step.title = `T+${next} s`;
        step.setAttribute("aria-describedby", caption.id);
        step.setAttribute("aria-pressed", String(next === input.atSec));
        row.append(step);
      }
      steps.append(row);
    }
    function showSteps() {
      if (steps.hasChildNodes()) return;
      boundary("nbf", input.nbfSec);
      boundary("exp", input.expSec);
    }
    if (clock !== "custom" || drafts.TIME.report) showSteps();
    if (drafts.TIME.report) renderResult(actions, result, drafts.TIME.report);
    if (original) {
      live = el("p", "", "small muted");
      card.append(live);
      tick();
    }
  }

  function renderResult(after: HTMLElement, result: HTMLElement, report: Report, announce = false) {
    const summary = el("p", "", "attempt-summary");
    summary.dataset.testid = "simulation-summary";
    if (announce) summary.setAttribute("role", "status");
    result.replaceChildren(summary);
    after.after(result);
    const details = el("details");
    const line = el("div", "", "row");
    const outcome = el("strong", report.outcome, "sim-outcome");
    outcome.dataset.testid = "simulation-outcome";
    const verdict = el(
      "span",
      report.verdict,
      `badge ${report.verdict === "FAIL" ? "danger" : report.verdict === "PASS" ? "good" : ""}`,
    );
    verdict.dataset.testid = "simulation-verdict";
    line.append(outcome, verdict);
    details.append(el("summary", "Technical details"), line);
    result.append(el("span", `Simulation · Attempt ${report.attempt}`, "small muted"));
    if (report.scenario.kind === "HTTP") result.append(renderHttpEvents(report.events));
    const { expected, expectedSource } = report.scenario;
    details.append(
      el(
        "p",
        expected ? `Expected ${expected} · ${expectedSource}` : "No expected outcome",
        "small muted",
      ),
    );
    const json = el("pre", JSON.stringify(report, null, 2));
    json.dataset.testid = "simulation-json";
    const toggle = btn("", () => {
      preview = !preview;
      updatePreview();
      if (preview) json.scrollIntoView({ block: "nearest" });
    });
    function updatePreview() {
      toggle.textContent = preview ? "Hide JSON" : "Preview JSON";
      toggle.setAttribute("aria-expanded", String(preview));
      if (preview) result.append(json);
      else json.remove();
    }
    result.append(details, toggle);
    updatePreview();
    const show = () => {
      if (!summary.isConnected) return;
      summary.textContent = simulationSummary(report);
      if (announce) summary.scrollIntoView({ block: "nearest" });
    };
    // Let assistive technology register the empty status before announcing the result.
    if (announce) requestAnimationFrame(show);
    else show();
  }
  return {
    render,
    seed,
    tick,
    latest: () => (lastRun ? structuredClone(lastRun) : null),
    clear() {
      resetClock("fixture");
      drafts.HTTP = { expectation: "fixture", report: null };
      preset = "DENIED_401";
      lastRun = null;
      attempt = 0;
    },
    leave() {
      preview = false;
      live = null;
    },
  };
}
