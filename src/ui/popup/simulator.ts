import {
  httpOutcomes,
  type Preset,
  projectReport,
  type Report,
  type TimeInput,
  timeOutcomes,
} from "../../contracts/report";
import { fixtureExpectation, maxOffset, relativeClock } from "../../domain/simulation";
import { httpPresets, renderHttpEvents } from "./http-simulation";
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
export function createSimulator(): Simulator {
  let mode: "TIME" | "HTTP" = "TIME";
  let preset: Preset = "DENIED_401";
  let clock = "fixture";
  let input = fixture();
  let targetCount = 2;
  let source = "Synthetic clock";
  let start: number | undefined;
  let original: { exp?: number } | null = null;
  let live: HTMLElement | null = null;
  let expectation = "fixture";
  let attempt = 0;
  let report: Report | null = null;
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
  function reset(clockId: string) {
    mode = "TIME";
    preset = "DENIED_401";
    clock = clockId;
    input = fixture(clock === "missing");
    targetCount = 2;
    source = "Synthetic clock";
    start = undefined;
    blocked = false;
    original = null;
    live = null;
    expectation = clock === "fixture" ? "fixture" : "";
    report = null;
    preview = false;
  }
  function seed(data: SimulationSeed) {
    reset("session");
    const value = relativeClock(data, Date.now() / 1000);
    targetCount = data.targets.length;
    if (!value.ok || !targetCount || targetCount > 20) {
      blocked = true;
      source = "Choose a preset. This session has no supported time window.";
      return;
    }
    input = value.input;
    start = value.start;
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

  function run(ui: UI) {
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
    report = null;
    ui.changed();
    if (!result.ok) {
      ui.refresh();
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
      ui.refresh();
      ui.notify("History full");
      return;
    }
    attempt = next.attempt;
    report = next;
    for (const event of [...next.events, next.outcome, next.verdict])
      ui.audit(event, "Simulation", attempt);
    ui.refresh();
  }

  function render(root: HTMLElement, ui: UI) {
    const body = el("div", "", "stack simulation");
    const tabs = el("div", "", "sim-fields");
    for (const kind of ["TIME", "HTTP"] as const) {
      const tab = btn(
        kind === "TIME" ? "Time" : "HTTP",
        () => {
          if (mode === kind) return;
          reset("fixture");
          mode = kind;
          ui.changed();
          ui.refresh();
        },
        mode === kind ? "primary" : "",
      );
      tab.setAttribute("aria-pressed", String(mode === kind));
      tabs.append(tab);
    }
    const card = el("section", "", "stack card");
    const result = el("section", "", "card stack");
    body.append(tabs, card);
    root.append(body);
    live = null;
    if (mode === "HTTP") renderHttp(card, ui);
    else renderTime(card, result, ui);
    card.append(el("p", "Server response not observed", "muted small"));
    if (report) {
      renderResult(result, ui, report);
      body.append(result);
    }
  }
  function renderHttp(card: HTMLElement, ui: UI) {
    const options: [string, string][] = Object.entries(httpPresets).map(([id, item]) => [
      id,
      item.name,
    ]);
    card.append(
      choice("HTTP scenario", options, preset, (next) => {
        if (!Object.hasOwn(httpPresets, next)) return;
        preset = next as Preset;
        expectation = "fixture";
        report = null;
        preview = false;
        ui.changed();
        ui.refresh();
      }),
      el("p", "Simulation · Target 1 · No network calls", "small muted"),
      el("p", httpPresets[preset].description),
      expectationField(ui, httpOutcomes, true),
      btn("Run sequence", () => run(ui), "primary"),
    );
  }
  function expectationField(ui: UI, values: readonly string[], allowFixture: boolean) {
    const options: [string, string][] = [
      ["", "No expectation"],
      ...values.map((item): [string, string] => [item, item]),
    ];
    if (allowFixture) options.unshift(["fixture", "Fixture"]);
    return choice("Expected outcome", options, expectation, (value) => {
      expectation = value;
      run(ui);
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
      options.push([`session-${index}`, `Token ${index + 1} · ${session.kind}`]);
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
        } else reset(next);
        ui.changed();
        ui.refresh();
      }),
    );
    card.append(controls);
    if (blocked) {
      card.append(el("p", source, "warning"));
      return;
    }
    controls.append(expectationField(ui, timeOutcomes, clock === "fixture"));
    const guide = el("div", "", "sim-origin");
    const example = el("p", "T+60 means 60 seconds after the test starts.", "small");
    example.id = "sim-offset-help";
    const targets = `${targetCount} target${targetCount === 1 ? "" : "s"}`;
    const heading = el("div", "", "row");
    heading.append(el("strong", `Test start (T0) · ${source}`), el("span", targets, "small muted"));
    guide.append(heading);
    if (start !== undefined) guide.append(el("p", utc(start), "small muted"));
    guide.append(example, clockGuide());
    card.append(guide);

    function offset(name: string, key: keyof TimeInput) {
      const node = el("input");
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
        report = null;
        result.remove();
        if (clock === "custom" && key !== "atSec") {
          for (const row of card.querySelectorAll(".sim-steps")) row.remove();
        }
        ui.changed();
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
      btn("Evaluate", () => run(ui), "primary"),
      btn("Reset", () => move(0)),
    );
    card.append(actions);
    function move(time: number) {
      input.atSec = time;
      run(ui);
    }
    function boundary(kind: "nbf" | "exp", time: number | null) {
      if (time === null || !Number.isFinite(time)) {
        card.append(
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
        const step = btn(name, () => move(next));
        step.disabled = next < 0 || next > maxOffset;
        step.title = `T+${next} s`;
        step.setAttribute("aria-describedby", caption.id);
        step.setAttribute("aria-pressed", String(next === input.atSec));
        row.append(step);
      }
      card.append(row);
    }
    if (clock !== "custom" || report) {
      boundary("nbf", input.nbfSec);
      boundary("exp", input.expSec);
    }
    if (original) {
      live = el("p", "", "small muted");
      card.append(live);
      tick();
    }
  }

  function renderResult(result: HTMLElement, ui: UI, report: Report) {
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
    result.append(el("span", `Simulation · Attempt ${report.attempt}`, "small muted"), line);
    if (report.scenario.kind === "HTTP") result.append(renderHttpEvents(report.events));
    const { expected, expectedSource } = report.scenario;
    result.append(
      el(
        "p",
        expected ? `Expected ${expected} · ${expectedSource}` : "No expected outcome",
        "small muted",
      ),
    );
    const toggle = btn(preview ? "Hide JSON" : "Preview JSON", () => {
      preview = !preview;
      ui.refresh();
    });
    toggle.setAttribute("aria-expanded", String(preview));
    result.append(toggle);
    if (preview) {
      const json = el("pre", JSON.stringify(report, null, 2));
      json.dataset.testid = "simulation-json";
      result.append(json);
    }
  }
  return {
    render,
    seed,
    tick,
    latest: () => (report ? structuredClone(report) : null),
    clear() {
      reset("fixture");
      attempt = 0;
    },
    leave() {
      preview = false;
      live = null;
    },
  };
}
