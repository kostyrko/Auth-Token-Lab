import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const folder = mkdtempSync(join(tmpdir(), "atl-clipboard-"));
const file = (name: string, text: string) => writeFileSync(join(folder, name), text);
file(
  "manifest.json",
  JSON.stringify({
    manifest_version: 3,
    name: "ATL Clipboard",
    version: "0.1.0",
    permissions: [],
    action: { default_title: "ATL Clipboard", default_popup: "popup.html" },
  }),
);
file(
  "popup.html",
  `<!doctype html><meta charset="utf-8"><style>body{width:300px}button{margin:6px;padding:8px}output{display:block}</style>
<button id="load">Load sample</button><button disabled id="raw">Copy token</button>
<button disabled id="prefix">Copy with Bearer</button><button disabled id="deny">Model denial</button>
<output>No sample</output><script src="clipboard.js"></script>`,
);
file(
  "clipboard.js",
  `let sample="";
const out=document.querySelector("output");
document.getElementById("load").onclick=()=>{
 sample="TEST_A";
 for(const button of document.querySelectorAll("button")) button.disabled=false;
 out.textContent="Ready";
};
async function write(value,writer){
 if(!sample)return;
 try{await writer(value);out.textContent="Copy confirmed"}
 catch{out.textContent="Clipboard blocked. Reveal and select manually."}
}
const copy=text=>navigator.clipboard.writeText(text);
document.getElementById("raw").onclick=()=>write(sample,copy);
document.getElementById("prefix").onclick=()=>write("Bearer "+sample,copy);
document.getElementById("deny").onclick=()=>write(sample,()=>Promise.reject());
`,
);
const ctx = await chromium.launchPersistentContext("", {
  headless: false,
  channel: "chromium",
  args: [`--load-extension=${folder}`, `--disable-extensions-except=${folder}`],
});
try {
  const manager = ctx.pages()[0];
  if (!manager) throw new Error("Missing browser");
  await manager.goto("chrome://extensions/");
  await manager
    .locator("extensions-item")
    .filter({ hasText: "ATL Clipboard" })
    .getByRole("button", { name: "Details" })
    .click();
  const pin = manager
    .locator("extensions-detail-view")
    .locator("#pin-to-toolbar, #pin-to-toolbar-toggle, #pin-to-toolbar-container cr-toggle");
  if ((await pin.count()) && (await pin.first().getAttribute("aria-pressed")) !== "true")
    await pin.first().click();
  const page = await ctx.newPage();
  await ctx.setOffline(true);
  await page.setContent(
    '<title>QA paste check</title><label>Paste sample <input type="password" autocomplete="off"></label><output>Waiting</output>',
  );
  await page.evaluate(() => {
    let index = 0;
    document.querySelector("input")?.addEventListener("paste", (event) => {
      event.preventDefault();
      const out = document.querySelector("output");
      if (out)
        out.textContent =
          event.clipboardData?.getData("text") === ["TEST_A", "Bearer TEST_A"][index++]
            ? `Match ${index}`
            : "Mismatch";
    });
  });
  console.log(
    "Use only after agreeing to replace the system clipboard. Click Load sample, Copy token, then paste into the test field. Repeat with Bearer.",
  );
  await page.getByText("Match 2").waitFor({ timeout: 300000 });
  console.log(
    "Both explicit pastes matched. Check denial and reopen, then press Return in the terminal.",
  );
  await new Promise<void>((resolve) => process.stdin.once("data", () => resolve()));
} finally {
  await ctx.close();
  rmSync(folder, { recursive: true, force: true });
}
