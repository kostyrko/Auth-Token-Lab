import type { TestSessions } from "../../application/test-sessions";
import type { CopyFormat } from "../../platform/browser/ephemeral-values";
import { createRecentTokens } from "./recent-tokens";
import type { createServices } from "./services";
import { tokenActions } from "./token-actions";
import { description, utc } from "./token-claims";
import { inspectionClock } from "./token-clock";
import { inputMessages, testTokenInput } from "./token-editor";
import { btn, el, type Panel, preferredApi } from "./ui";

type TabTest = Panel & {
  prune: (ids: string[]) => void;
  hasSettings: () => boolean;
};

function copyChoice(current?: CopyFormat) {
  const field = el("label", "After saving", "field");
  const select = el("select");
  select.setAttribute("aria-label", "After saving");
  select.add(new Option("Don’t copy", ""));
  select.add(new Option("Copy token", "raw"));
  select.add(new Option("Copy with Bearer", "bearer"));
  select.value = current ?? "";
  const hint = el(
    "small",
    "Each save for this API copies to the system clipboard. Clipboard history may keep a copy.",
    "warning",
  );
  hint.hidden = !current;
  select.onchange = () => {
    hint.hidden = !select.value;
  };
  field.append(select, hint);
  return { field, select };
}

// Show one API at a time, using the same assignments as the full Tokens list.
export function createTabTest(
  sessionsForView: () => TestSessions,
  services: ReturnType<typeof createServices>,
  stop: () => void,
): TabTest {
  const recent = createRecentTokens();
  const formats = new Map<string, CopyFormat>();
  const hasSettings = () => recent.enabled || formats.size > 0;
  let selected = "";
  let dispose: (() => void) | undefined;
  let tick: (() => void) | undefined;

  function leave() {
    recent.leave();
    dispose?.();
    dispose = tick = undefined;
  }

  return {
    leave,
    hasSettings,
    historyImpact: () =>
      hasSettings()
        ? [
            "This clears recent test tokens and turns off remembering and copying on save. Clipboard copies remain.",
          ]
        : [],
    prune(ids) {
      recent.prune(ids);
      for (const id of formats.keys()) if (!ids.includes(id)) formats.delete(id);
    },
    clear() {
      leave();
      recent.clear();
      formats.clear();
      selected = "";
    },
    tick() {
      tick?.();
      recent.tick();
    },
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
      const preferred = preferredApi(ui, ui.services);
      if (preferred) selected = preferred.id;
      else if (!ui.services.some((s) => s.id === selected))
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
      const recentRoot = el("div");
      card.append(field, body, recentRoot);
      picker.onchange = () => {
        selected = picker.value;
        const chosen = ui.services.find((api) => api.id === selected);
        if (chosen) ui.selectApi?.(chosen);
        ui.notify("");
        show();
        field.scrollIntoView({ block: "start" });
      };

      function show(edit = false) {
        leave();
        refresh.disabled = false;
        if (edit) ui.notify("");
        body.replaceChildren();
        recentRoot.replaceChildren();
        recent.render(recentRoot, ui);
        const api = ui.services.find((s) => s.id === selected);
        const owner = sessions.list().find((s) => s.services.includes(selected));
        if (!api || !owner || edit) {
          body.append(
            el(
              "p",
              "Paste a token from your QA account. To read the token the app really sends, go back to Tokens and use Latest token per API.",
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
          const choice = copyChoice(formats.get(api.id));
          const save = btn(
            "Save token",
            async () => {
              const format = choice.select.value;
              if (format !== "" && format !== "raw" && format !== "bearer") return;
              const events = format ? 2 : 1;
              if (save.disabled || !save.isConnected || !ui.room(events)) return;
              save.disabled = choice.select.disabled = true;
              input.readOnly = true;
              const valid = await ui.checkContext().catch(() => false);
              if (!save.isConnected || selected !== api.id) return;
              save.disabled = choice.select.disabled = false;
              input.readOnly = false;
              if (!valid || services.target() !== target) {
                input.value = "";
                refresh.disabled = false;
                return fail("The page changed. Reopen the extension on your QA site.");
              }
              if (!ui.room(events)) return fail(inputMessages["History full"]);
              const result = sessions.create(input.value, [api.id]);
              if ("error" in result) return fail(inputMessages[result.error]);
              recent.remember(input.value, api.id);
              if (format) formats.set(api.id, format);
              else formats.delete(api.id);
              ui.changed();
              ui.audit("ASSIGNED", "Manual");
              show();
              ui.notify(`Saved a test token for ${api.name}`);
              const saved = body.querySelector("h3");
              saved?.focus({ preventScroll: true });
              body.scrollIntoView({ block: "start" });
              if (!format) return;
              const revision = ui.revision;
              const ok = await sessions.copyAs(result.id, format, ui.copy);
              if (!saved?.isConnected || ui.revision !== revision || selected !== api.id) return;
              ui.audit(ok ? "COPY_OK" : "COPY_DENIED", "Manual");
              if (!ok)
                return ui.notify(
                  "Token saved. Clipboard blocked. It may still hold an older token.",
                );
              ui.notify(
                format === "raw"
                  ? "Saved and copied token only"
                  : "Saved and copied with Bearer prefix",
              );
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
          body.append(label, error, choice.field, actions);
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
        tick = inspectionClock(body, facts, ui, owner.id);
        dispose = tokenActions(body, owner, sessions, ui, facts, "site");
        body.append(btn("Replace token", () => show(true)));
        const format = formats.get(api.id);
        if (format) {
          const status = el("div", "", "row");
          status.append(
            el("small", format === "raw" ? "On save · Copy token" : "On save · Copy with Bearer"),
            btn(
              "Turn off copying on save",
              () => {
                formats.delete(api.id);
                status.remove();
                title.focus();
                ui.notify("Copying on save turned off for this API.");
              },
              "quiet",
            ),
          );
          body.append(status);
        }
      }
      show();
    },
  };
}
