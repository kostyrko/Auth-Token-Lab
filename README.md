# Auth Token Lab

A local Chrome extension for QA. Find possible APIs on the current tab,
assign your own test samples and reproduce expiry or HTTP scenarios.
No account, cloud service or AI provider is required.

**Use a dedicated test profile and synthetic samples.** Only inspect
applications you have permission to test. Closing the popup ends the
session. Copies may remain in your system clipboard and its history.

**Local evaluation only.** The [regression report](docs/qa/ATL-033.md) lists the remaining native checks. Release approval is pending the two-person pilot.

## Install the unpacked MVP

1. From a clean checkout use Node.js 26.14.0 (see `.nvmrc`) and
   npm 11.21.3. Run `npm ci`, `npm run check` and `npm run build`.
   The first dependency download needs network access unless cached.
2. In your test profile open `chrome://extensions/`, enable **Developer
   mode**, click **Load unpacked** and select `dist/` containing
   `manifest.json`. Pin **Auth Token Lab** to the toolbar.
3. Check [the manifest](public/manifest.json) and the extension's
   details. The MVP uses `activeTab` for temporary access after your
   click and `scripting` to read resource timing metadata in the main
   frame's isolated world. It requests no permanent host access,
   cookie access or clipboard permissions. No background worker runs.
4. After rebuilding, click **Reload** on the extension card. The
   installed package runs locally without a development server.

## Try Demo first

Open the toolbar popup and choose **Demo**. Confirm with **Continue**
if prompted. Under **Tokens**, Web and Management share sample A.
Reports uses B. **Storage** shows synthetic Cookies, Local and Session
metadata. The extension cannot read the site's stored values.

In **Simulator**, use the **60 seconds** clock. Compare **exp − 1s**
with **At exp**. The first instant is inside the window and the second
is expired. The simulation leaves live countdowns untouched. For HTTP,
choose a preset and **Run sequence**. A 401 alone cannot prove expiry.
A 403 alone leaves the cause unknown.

Choose **Export**, review the expectation and computed outcome in the
JSON or prompt preview, then explicitly copy the selected format. An
edit or a 60-second timeout requires a fresh preview. No request goes
to an API or AI service. A simulation result describes the local rule.
Server behavior requires separate evidence.

## Check a QA page

1. Exercise the app on an HTTP(S) page. Open the flask icon in
   **Current tab** mode. **Refresh APIs** rereads the available timeline.
   Candidate names come from path rules. They cannot identify which
   credential a service used. Frames, cleared entries and earlier
   traffic may be missing. Restricted pages can deny access. Use
   **Add service alias** for a missing target.
2. Under **Tokens**, choose **Add token**, select one or more services,
   enter one synthetic sample and click **Assign**. Repeat for a
   different API. Review **Used by** before changing a shared mapping.
   The extension never captures authorization headers or signs you in.
3. Open a card. **Reveal** briefly shows a manual sample. **Copy token**
   gives the value alone for a local Swagger-style field that adds its
   own prefix. **Copy with Bearer** includes one prefix. Check the target
   and format before pasting. If a copy is blocked, the clipboard may
   still hold an older entry. Never paste it as a fallback.
4. **Time claims** shows unverified dates when available. Declared
   lifetime is `exp − iat`. The countdown measures time left until
   `exp`. Missing dates and opaque samples limit the calculation. Set
   the expected lifetime, alert threshold and theme in **Settings**.
   Alerts apply while the popup is open. Signature validity and backend
   acceptance remain unknown.

## End a session or remove the build

Use **Pause** and **Resume** to interrupt work. **History** lists local
attempts. **Clear history** removes this record. Use **Stop** to end
access or **Clear session** to discard your work. Manual samples,
mappings, previews, history and settings live only in popup memory.
Opening the popup again can rediscover services without restoring any
assigned samples.

An isolated mapping of service IDs contains no tokens. It may remain in
the document for up to five minutes after the last read. **Stop**
invalidates it. Closing the popup ends further reads. Neither action
erases clipboard history. Clear the test clipboard and destination field
separately.

To roll back, disable the extension in `chrome://extensions/`, choose
**Remove** and confirm. Verify the toolbar icon and extension card are
gone. Turn off Developer mode if you enabled it only for this check.
Return to the manual workflow.

## Local checks

- `npm run fixtures` starts two loopback applications. Open **Fixture A**
  or **Fixture B** from the printed links. Wait for readiness before
  clicking the toolbar icon. For A, click **Schedule A6 in 15s** before
  opening the popup, wait for the next step, then **Refresh APIs**.
  See the [fixture map](docs/qa/ATL-002.md). Press Ctrl+C to stop.
- Install Chromium once with `npx playwright install chromium`. Run
  `npm test` for the build and unit, UI, fixture and extension suites.
  Run `node scripts/check-time-mutation.ts` for the expiry regression
  check in a disposable copy.
- Check the [pilot scorecard](docs/pilot.md) for native toolbar tasks,
  independent reproduction and the release decision criteria.

## Experimental build

Run `npm run build:labs` and load `dist-labs/` separately in a test profile.
The footer shows **Experimental**. These features remain outside the
default package while the pilot is pending. The manifest and permissions
are identical. Do not mix the two directories.

- **Compare** captures before and after metadata in the current session.
  A Demo exercise compares independent and shared refresh policies.
  See [ATL-026](docs/qa/ATL-026.md).

- **Inject** changes only a synthetic fixture after preview and confirmation.
  It can simulate a missing Demo cookie, a different expiry or a malformed
  sample. It cannot change any page or browser credentials.
  **Restore** undoes the last confirmed change if the session still matches.
  See [ATL-027](docs/qa/ATL-027.md) and [ATL-028](docs/qa/ATL-028.md).

- **Generate tests** lets you select cases in order, choose the evidence layer
  and review each proposed expectation. Changing it resets confirmation.
  Preview and copy JSON, Markdown, an AI prompt or a Playwright TypeScript
  draft. Pair the helper with exported JSON and a reviewed project fixture.
  Missing adapters and unconfirmed expectations fail the draft.
  See [selection](docs/qa/ATL-030.md) and [export](docs/qa/ATL-031.md).

Run `npm run test:labs` to build and check the experimental package in Chromium and audit its output.

Run `npm run test:project-fit` to check [two disposable Playwright
projects](docs/qa/ATL-032.md) offline. One already covers the boundary.
The other consumes the exported case through its existing Page Object.

The [storage and side panel decision](docs/decisions/ATL-029.md) and
[Playwright integration decision](docs/decisions/ATL-033.md) explain why
the current build keeps the local popup and reviewed exports.

## Icons

The four PNGs in `public/icons/` are included in the repository. To regenerate
them after changing [the SVG source](artwork/lab.svg), use `rsvg-convert` from
librsvg. The regular build does not require this tool.

```sh
for size in 16 32 48 128; do
  rsvg-convert --width "$size" --height "$size" artwork/lab.svg --output "public/icons/lab-$size.png"
done
```
