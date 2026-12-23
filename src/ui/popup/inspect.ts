import { EphemeralValues, type InputError } from "../../platform/browser/ephemeral-values";
import { tokenActions } from "./token-actions";
import { appendClaims, description } from "./token-claims";
import { inspectionClock } from "./token-clock";
import { compareForm } from "./token-compare";
import { inputMessages, testTokenInput } from "./token-editor";
import { btn, el, type Panel, type SimulationSeed, type UI } from "./ui";

export function exampleJWT() {
  const encode = (data: object) =>
    btoa(JSON.stringify(data)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    aud: "sample-api",
    iat: now - 600,
    nbf: now - 595,
    exp: now + 1200,
    scope: "orders.read reports.read",
    roles: ["viewer"],
    permissions: ["reports:download"],
  };
  return [encode({ typ: "JWT" }), encode(payload), "example"].join(".");
}

type Inspector = Panel & { simulationSeed: () => SimulationSeed | undefined };

export function createInspector(startWithExample = false): Inspector {
  const values = new EphemeralValues();
  let seed: SimulationSeed | undefined;
  let dispose: (() => void) | undefined;
  let update: (() => void) | undefined;
  function clear() {
    dispose?.();
    dispose = undefined;
    update = undefined;
    seed = undefined;
    values.clear();
  }
  function render(root: HTMLElement, ui: UI) {
    clear();
    const card = el("section", "", "stack card inspector");
    const header = el("div", "", "row");
    const back = btn("Back to tokens", () => ui.go("Tokens"), "quiet");
    header.append(el("h2", "Inspect token"), back);
    const comparison = compareForm();
    const compareCard = el("section", "", "stack card");
    compareCard.append(comparison.details);
    root.append(header, card, compareCard);
    const label = el("label", "Test token", "field");
    const error = el("p", "", "danger small");
    error.setAttribute("role", "alert");
    function reject(reason: InputError) {
      input.value = "";
      error.textContent = inputMessages[reason];
      input.focus();
    }
    const input = testTokenInput(() => reject("INVALID_CHARACTERS"));
    input.addEventListener("input", () => {
      error.textContent = "";
    });
    label.append(input);
    dispose = () => {
      input.value = "";
      comparison.clear();
    };
    function show(sample: boolean) {
      if (!input.isConnected) return;
      const result = values.put(sample ? exampleJWT() : input.value);
      input.value = "";
      if ("error" in result) return reject(result.error);
      const id = result.id;
      const facts = values.describe(id);
      const another = btn("Inspect another", () => {
        clear();
        ui.notify("");
        ui.refresh();
        root.querySelector("input")?.focus();
      });
      header.replaceChildren(el("h2", sample ? "Example JWT" : "Token details"), back);
      card.replaceChildren(description(facts));
      update = inspectionClock(card, facts, ui);
      if (facts.parseStatus === "UNVERIFIED" && facts.dates.exp !== undefined) {
        seed = { targets: [1], example: sample, ...facts.dates };
        const simulate = btn(
          "Simulate expiry",
          () => {
            if (seed && card.isConnected) ui.go("Simulator");
          },
          "primary",
        );
        const hint = el(
          "p",
          "Simulation keeps only the time fields and clears this token.",
          "small muted",
        );
        hint.id = "simulate-expiry-hint";
        simulate.setAttribute("aria-describedby", hint.id);
        card.append(simulate, hint);
      }
      const release = tokenActions(
        card,
        { id, source: sample ? "Demo" : "Manual" },
        values,
        ui,
        facts,
        "inspect",
      );
      dispose = () => {
        release();
        comparison.clear();
      };
      appendClaims(card, facts, ui.expectedTtl);
      card.append(another);
      root.scrollTop = 0;
      back.focus({ preventScroll: true });
    }
    const actions = el("div", "", "actions");
    actions.append(
      btn("Inspect", () => show(false), "primary"),
      btn("Try example JWT", () => show(true)),
    );
    input.onkeydown = (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      show(false);
    };
    card.append(
      el(
        "p",
        "Paste a test token to read its permissions and expiry. No API assignment is needed.",
      ),
      label,
      error,
      actions,
      el(
        "p",
        "Use a token from your QA account. Leaving this view clears it. Nothing is sent to a server.",
        "small muted",
      ),
    );
    if (startWithExample) {
      startWithExample = false;
      show(true);
    }
  }
  return { render, clear, leave: clear, tick: () => update?.(), simulationSeed: () => seed };
}
