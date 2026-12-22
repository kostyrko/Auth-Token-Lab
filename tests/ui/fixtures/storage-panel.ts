import { createStorage } from "../../../src/ui/popup/storage";
import { btn, el, type Meta } from "../../../src/ui/popup/ui";

const storage = createStorage();
const root = el("main");
const prompt = el("p");
const meta: Meta = {
  services: [],
  epoch: "test",
  cookiePresent: true,
  cookieExpiry: Date.UTC(2030, 0, 1, 10, 20) / 1000,
  summaries: [
    {
      id: "B",
      kind: "Demo",
      status: "IN_WINDOW",
      services: ["reports"],
      exp: Date.UTC(2030, 0, 1, 10, 15) / 1000,
    },
    {
      id: "A",
      kind: "Demo",
      status: "IN_WINDOW",
      services: ["web"],
      exp: Date.UTC(2030, 0, 1, 10, 30) / 1000,
    },
  ],
};
const ui = {
  demo: false,
  switchMode: () => {
    prompt.textContent = "Demo confirmation requested";
  },
  meta: () => {
    if (!ui.demo) throw new Error("Non-Demo metadata access");
    return meta;
  },
};
function render() {
  root.replaceChildren();
  storage.render(root, ui);
}
document.body.append(
  root,
  prompt,
  btn("Confirm Demo", () => {
    storage.clear();
    ui.demo = true;
    render();
  }),
  btn("Remove root cookie", () => {
    meta.cookiePresent = false;
    render();
  }),
  btn("Remove date", () => {
    delete meta.cookieExpiry;
    render();
  }),
  btn("Replace sample", () => {
    meta.summaries = [{ id: "A", kind: "JWT", status: "IN_WINDOW", services: ["web"], exp: 1 }];
    render();
  }),
);
render();
