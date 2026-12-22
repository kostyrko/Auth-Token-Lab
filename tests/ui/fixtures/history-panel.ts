import { createHistory } from "../../../src/ui/popup/history";
import { btn, el } from "../../../src/ui/popup/ui";

const root = el("main");
const counter = el("p", "Clears 0");
let count = 0;
const panel = createHistory(() => {
  counter.textContent = `Clears ${++count}`;
});
const { audit, room } = panel;
function open() {
  root.replaceChildren();
  panel.render(root);
}
function retry(attempt: number, verdict: string) {
  if (!room(3)) return;
  for (const step of ["TIME_EVALUATED", "EXPIRED", verdict]) audit(step, "Simulation", attempt);
}
document.body.append(
  root,
  counter,
  btn("Run example", () => {
    audit("ASSIGNED", "Manual");
    retry(1, "PASS");
    retry(2, "FAIL");
    audit("PREVIEWED", "Export", 2);
    audit("COPY_DENIED", "Export", 2);
    audit("TEST_MARKER", "Manual");
  }),
  btn("Add event", () => audit("EXPIRING", "Demo")),
  btn("Fill history", () => {
    panel.leave();
    while (room(1)) audit("Read", "APIs");
    open();
  }),
  btn("Close session", () => {
    panel.clear();
    open();
  }),
);
open();
