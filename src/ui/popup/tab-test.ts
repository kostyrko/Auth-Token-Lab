import type { TestSessions } from "../../application/test-sessions";
import { alertActive } from "../../domain/time";
import { inspectTime } from "../../domain/token-summary";
import type { createServices } from "./services";
import { tokenActions } from "./token-actions";
import { description, utc } from "./token-claims";
import { tokenClock } from "./token-clock";
import { inputMessages, testTokenInput } from "./token-editor";
import { btn, el, type Panel } from "./ui";

// Show one API at a time, using the same assignments as the full Tokens list.
export function createTabTest(
  sessionsForView: () => TestSessions,
  services: ReturnType<typeof createServices>,
  stop: () => void,
): Panel {
  let selected = "";
  let dispose: (() => void) | undefined;
  let tick: (() => void) | undefined;

  function leave() {
    dispose?.();
    dispose = tick = undefined;
  }

  return {
    leave,
    clear() {
      leave();
      selected = "";
    },
    tick: () => tick?.(),
    render(root, ui) {
      leave();
      const target = services.target();
      const bar = el("div", "", "row");
      bar.append(
        btn("Back to tokens", () => ui.go("Tokens"), "quiet"),
        btn("Stop testing", stop),
      );
      root.append(bar);
      if (!target) {
        root.append(
          el("p", ui.assignmentBlock?.() || "Couldn’t scan this page. Go back to Tokens to retry."),
        );
        return;
      }

      const sessions = sessionsForView();
      const card = el("section", "", "card stack token-card tab-test");
      const heading = el("div", "", "row");
      const refresh = btn("Refresh APIs", () => {
        ui.notify("");
        void services.refresh();
      });
      refresh.title = "Check recent API activity. Your test tokens stay the same.";
      heading.append(el("h2", target.site ?? "Current tab"), refresh);
      card.append(heading);
      root.append(card);
      if (!ui.services.length) {
        card.append(
          el(
            "p",
            "No APIs found. Use a feature on the site and choose Refresh APIs, or go back to Tokens and add a service alias.",
          ),
        );
        return;
      }
      if (!ui.services.some((s) => s.id === selected))
        selected = ui.services.length === 1 ? (ui.services[0]?.id ?? "") : "";
      const field = el("label", "API", "field");
      const picker = el("select");
      picker.setAttribute("aria-label", "API");
      picker.add(new Option("Choose an API", ""));
      for (const [index, api] of ui.services.entries()) {
        const duplicate = ui.services.some(
          (other) => api.name === other.name && api.id !== other.id,
        );
        const title = duplicate ? `${api.name} (#${index + 1})` : api.name;
        picker.add(new Option(title, api.id, false, selected === api.id));
      }
      field.append(picker);
      const body = el("div", "", "stack");
      card.append(field, body);
      picker.onchange = () => {
        selected = picker.value;
        ui.notify("");
        show();
      };

      function show(edit = false) {
        leave();
        refresh.disabled = false;
        if (edit) ui.notify("");
        body.replaceChildren();
        const api = ui.services.find((s) => s.id === selected);
        const owner = sessions.list().find((s) => s.services.includes(selected));
        if (!api || !owner || edit) {
          body.append(
            el(
              "p",
              "Use a test token supplied by your team. The extension doesn’t read sign-in tokens from requests.",
              "small muted",
            ),
          );
          if (!api) return;
          if (api.confidence === "Candidate") {
            body.append(
              el(
                "p",
                "This group can include several services. Confirm the API before saving a token.",
                "small warning",
              ),
            );
          }
          const label = el("label", "Test token", "field");
          const error = el("span", "", "danger small");
          error.setAttribute("role", "alert");
          function fail(message: string) {
            error.textContent = message;
            input.setAttribute("aria-invalid", "true");
            input.focus();
          }
          const input = testTokenInput(() => {
            input.value = "";
            refresh.disabled = false;
            fail(inputMessages.INVALID_CHARACTERS);
          });
          label.append(input);
          input.oninput = () => {
            refresh.disabled = !!input.value;
            error.textContent = "";
            input.removeAttribute("aria-invalid");
          };
          const actions = el("div", "", "actions");
          const save = btn(
            "Save token",
            async () => {
              if (save.disabled || !save.isConnected || !ui.room(1)) return;
              save.disabled = true;
              input.readOnly = true;
              const valid = await ui.checkContext().catch(() => false);
              if (!save.isConnected) return;
              save.disabled = false;
              input.readOnly = false;
              if (!valid || services.target() !== target) {
                input.value = "";
                refresh.disabled = false;
                return fail("The page changed. Reopen the extension on your QA site.");
              }
              if (!ui.room(1)) return fail(inputMessages["History full"]);
              const result = sessions.create(input.value, [api.id]);
              if ("error" in result) return fail(inputMessages[result.error]);
              ui.changed();
              ui.audit("ASSIGNED", "Manual");
              show();
              ui.notify(`Saved a test token for ${api.name}`);
              body.querySelector("h3")?.focus({ preventScroll: true });
              body.scrollIntoView({ block: "start" });
            },
            "primary",
          );
          input.onkeydown = (event) => {
            if (event.key === "Enter" && !event.isComposing) save.click();
          };
          actions.append(save);
          if (owner) {
            body.append(el("p", `Only ${api.name} will switch to the new token.`, "small"));
            actions.append(
              btn("Cancel", () => {
                show();
                picker.focus();
              }),
            );
          }
          body.append(label, error, actions);
          if (edit) input.focus();
          dispose = () => {
            input.value = "";
          };
          return;
        }

        const facts = sessions.describe(owner.id);
        const line = el("div", "", "row");
        const title = el("h3", `${api.name} · Session ${owner.id}`);
        title.tabIndex = -1;
        const added = sessions.addedAt(owner.id);
        line.append(title, description(facts));
        body.append(
          line,
          el(
            "small",
            added === undefined
              ? "Manually supplied"
              : `Last supplied by you · ${utc(Math.floor(added / 1000))}`,
            "muted",
          ),
        );
        const clock = tokenClock(body, owner.id, facts);
        tick = () => {
          const time = inspectTime(facts, Date.now() / 1000);
          clock(time, alertActive(time.remaining, ui.alertLead));
        };
        tick();
        dispose = tokenActions(body, owner, sessions, ui, facts, "site");
        body.append(btn("Replace token", () => show(true)));
      }
      show();
    },
  };
}
