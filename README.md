# Auth Token Lab

Auth Token Lab is a Chrome extension for testing authentication flows.
Inspect a sample JWT, model how several APIs share a session and check
what should happen at the exact moment a token expires. Everything runs
locally without an account, cloud service or AI provider.

[Online guide](https://kostyrko.github.io/Auth-Token-Lab/) · [Try the interactive demo](https://kostyrko.github.io/Auth-Token-Lab/demo.html#example) · [Download the extension](https://kostyrko.github.io/Auth-Token-Lab/#download) · [Changelog](https://kostyrko.github.io/Auth-Token-Lab/#changelog)

The browser demo lets you [test expiry](https://kostyrko.github.io/Auth-Token-Lab/demo.html#example)
or [split a shared session](https://kostyrko.github.io/Auth-Token-Lab/demo.html#demo)
using built-in samples. It runs without installation and has no access to your
tabs or clipboard. [Install the extension](#install) for API detection and
your own synthetic test samples.

**Use a dedicated test profile and synthetic samples.** Only inspect
applications you have permission to test. Closing the popup ends the
session. Copies may remain in your system clipboard and its history.

**QA preview.** The [0.1.0 regression report](docs/qa/ATL-033.md)
lists outstanding native checks. The 0.3.0 build still needs a manual
review and the two-person pilot.

## Feature guide

Labs includes every MVP feature plus the tools marked **Labs only**.
Both builds use the same Chrome permissions.

| Where to go                                                         | What you can check                                                                                            |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| [Tokens → Inspect token](#inspect-a-token-without-assigning-an-api) | Read permissions, roles, scopes and dates in a test JWT without setting up a service.                         |
| [Tokens → How detection works](#read-the-api-list)                  | See why recent requests were grouped as possible APIs and when to rename a service.                           |
| [Tokens → Assign test token](#check-a-qa-page)                      | Give APIs separate samples or share one across services. Reveal a sample or copy it with or without `Bearer`. |
| [Storage](#compare-cookie-and-token-expiry)                         | In Demo, compare a cookie’s expiry with its token and inspect example local and session storage entries.      |
| [Simulator → Time](#check-the-exact-expiry-boundary)                | Move a test clock across start and expiry boundaries. Try a custom window or a token with no expiry.          |
| [Simulator → HTTP](#rehearse-a-refresh-and-export-the-result)       | Rehearse a 401 or 403 and follow a simulated refresh through success, denial or timeout.                      |
| [History](#end-a-session-or-remove-the-build)                       | Find a simulation attempt or filter session events by source.                                                 |
| [Export](#rehearse-a-refresh-and-export-the-result)                 | Preview and copy the latest simulation as JSON or an AI prompt.                                               |
| [Settings](#check-a-qa-page)                                        | Set the expected lifetime and expiry warning in minutes, choose a theme and check API detection status.       |
| [Compare](#experimental-build) · **Labs only**                      | See which APIs changed between snapshots and explore shared and independent refresh policies.                 |
| [Inject](#experimental-build) · **Labs only**                       | Change a Demo cookie or token, inspect the effect, then restore the last change.                              |
| [Generate tests](#experimental-build) · **Labs only**               | Choose cases and expected outcomes, then prepare a test plan or a Playwright TypeScript draft.                |

## Install

1. Choose one build. If you have a ZIP, extract it into a dedicated
   folder. If you have a checkout, use Node.js 26.14.0 (see `.nvmrc`)
   and npm 11.21.3. Run `npm ci` and `npm run check`, then
   `npm run build` for the MVP (`dist/`) or `npm run build:labs` for Labs
   (`dist-labs/`). Downloading uncached dependencies needs network access.
2. In your Chrome test profile, open `chrome://extensions/`, enable
   **Developer mode**, click **Load unpacked** and select the folder
   containing `manifest.json`. Keep this folder in place. Pin the flask
   icon to your toolbar.
3. On first installation the offline guide opens in a new tab.
   Try a sample JWT or launch Demo from the guide.
   Both tutorials use a separate tab with API detection off. Updates
   and reloads skip the welcome page.
4. After rebuilding in the same folder, click **Reload** on the extension
   card. Both builds work without a development server.

To reopen the guide, select **Guide** in the footer or **? → Open guide**.
Confirming this action in the toolbar closes the popup and ends that
session. The guide receives no session data. For a reminder while
working, open **?** and stay in the quick guide. The [guide source](public/guide.html)
ships with the extension so its tutorials match the installed version.

The [manifest](public/manifest.json) grants `activeTab` for temporary
access after your click and `scripting` to read resource timing metadata
in the main frame’s isolated world. The extension requests no permanent
host access, cookie access or clipboard permissions. Its service worker
handles `runtime.onInstalled` solely to open the bundled guide on a fresh
install. It never reads page traffic or stores test samples.

## Inspect a token without assigning an API

Choose **Tokens → Inspect token → Try example JWT**. Look for
`reports:download` under **Permissions & metadata**. To use your own
synthetic sample, paste one line of up to 16 KiB with or without a
single `Bearer` prefix and press **Inspect**. The inspector works even
on pages where API detection is unavailable.

- **Permissions & metadata** decodes selected, unverified JWT fields
  locally. The view can show permissions, scopes (`scope` and `scp`),
  roles including realm and resource roles, audience, issuer, type and
  algorithm. It filters long or sensitive-looking entries and limits
  URLs to their origin. A missing field leaves access unknown. Only the
  server can confirm authorization. The lab cannot decrypt JWE or infer
  permissions from an opaque value.
- **Reveal** displays the sample for ten seconds. When you switch windows,
  the value is masked and the permissions panel closes. Leaving the
  inspector discards this sample. The raw value and permission details
  stay out of history and exports.
- **Simulate expiry** copies the time fields to a test clock. T0 marks
  the test start, usually the issue time (`iat`). The window opens at
  `nbf` and closes at `exp`. At the exact expiry time the token is expired.
  The simulator shows which reference time it used.

The toolbar popup uses up to 600 px of height. **Taller window ↗**
opens a separate 540 × 750 px window for manual tests and Demo, subject
to available screen space. It starts empty. The toolbar popup closes
and its tokens, detected services and history do not transfer. Use
the toolbar on the site whenever you need automatic API detection.

## Try Demo

Choose **Demo → Continue**. Under **Tokens**, Web API and Management
API share sample A. Reports API uses B. **Storage → Switch to Demo**
is a shortcut to the sample cookie list from a regular session.
Switching modes clears the current tokens, assignments and history.

### Compare cookie and token expiry

Open **Storage → Cookies**. Filter by `qa_session` and select the entry
with path `/`. In a fresh Demo it expires ten minutes before session A.
Select **Compare without the cookie date** and the result becomes
inconclusive. The entry under `/web` has the same name and a different
scope. Use **Local** and **Session** to compare key scope across stores.
All entries are synthetic. The extension cannot read the site’s stored
values.

### Check the exact expiry boundary

In **Simulator → Time**, choose **60 seconds**. The test clock starts
at T0. The sample becomes usable at five seconds and expires at sixty.
Try the following controls without waiting for the countdown.

| Button       | Test time | Expected result |
| ------------ | --------- | --------------- |
| **nbf − 1s** | T+4 s     | `NOT_YET`       |
| **At nbf**   | T+5 s     | `IN_WINDOW`     |
| **exp − 1s** | T+59 s    | `IN_WINDOW`     |
| **At exp**   | T+60 s    | `EXPIRED`       |

The original countdown keeps running independently. To try your own
values, select **Custom window**, enter seconds relative to T0 and
choose **Evaluate**. An absent expiry can leave the result `UNKNOWN`.

### Rehearse a refresh and export the result

Choose **Simulator → HTTP → Refresh succeeds → Run sequence**. Expect
one 401, one successful refresh and one successful retry. Compare with
**Refresh timeout**, which ends without a retry. A 401 alone cannot
prove expiry. A 403 alone leaves the cause unknown.

The verdict compares the simulated result with the selected **Expected
outcome**. With no expectation the verdict is `UNASSESSED`. To share
the latest attempt, open **Export**, choose **Preview JSON** or
**Preview AI prompt**, review it and click the matching copy button.
An edit or a 60-second timeout requires a fresh preview. No request goes
to an API or AI service. Server behavior requires separate evidence.

## Check a QA page

1. Exercise the app on an HTTP(S) page. Open the flask icon in
   **Current tab** mode. **Refresh APIs** rereads the available timeline.
   It does not renew tokens. The scan considers fetch and XHR requests
   among the last 500 resource entries and shows up to 20 groups.
   Frames, cleared entries and earlier traffic may be missing.
   Restricted pages can deny access. Use **Add service alias** for a
   missing target.
2. Under **Tokens**, choose **Add token**, select one or more services,
   enter one synthetic sample and click **Assign**. Repeat for a
   different API. **Assign test token** preselects that service. Review
   **Used by** before changing a shared mapping. To split a shared
   session, choose **Change Management API → Only Management API**,
   enter another sample and choose **Replace assignment**. Web API
   retains its original sample.
   The extension never captures authorization headers or signs you in.
3. Open a card. Expand **Permissions & metadata** for an assigned JWT.
   **Reveal** briefly shows a manual or Demo sample. **Copy token**
   gives the value alone for a local Swagger-style field that adds its
   own prefix. **Copy with Bearer** includes one prefix. Check the target
   and format before pasting. If a copy is blocked, the clipboard may
   still hold an older entry. Never paste it as a fallback.
4. **Time claims** shows unverified dates when available. The declared
   lifetime (TTL) is `exp − iat`. The countdown measures time left until
   `exp`. Missing dates and opaque samples limit the calculation. In
   **Settings**, set **Expected TTL** to compare declared and expected
   lifetimes. Set **Expiry warning** to zero to disable alerts. Warnings
   apply while the popup is open. Signature validity and backend
   acceptance remain unknown.

### Read the API list

**Detected · Candidate · 1 request** means the scan found one matching
request and could not identify the service from its path. Unrecognized
paths from the same origin share one candidate. Use **Rename** to give
it a label you recognize.

**Known prefix** means a path matched `/api/web`, `/api/management` or
`/api/reports`, optionally with `v1` or `v2` after `/api/`. For example,
`/api/v1/web/orders` and `/api/v1/management/users` appear separately
even on the same origin. The list cannot tell you which credential a
service used. Assign test samples to model your expected setup.

## End a session or remove the build

**Pause** preserves the last list and suspends scans and assignments.
Countdowns continue. **Resume** scans again. **Stop** removes services,
aliases and assigned samples. Reopen the popup to restart detection.

**History** groups local events by attempt. Filter by source to find
assignment changes, simulations or copy attempts. The log holds 200
events. **Clear history → Confirm clear** removes the log, invalidates
export previews and clears Labs snapshots, undo state and test selections.

**Clear session** also discards samples and mappings. Closing the popup
ends the session, including its settings. Reopening it can rediscover
services without restoring any assigned samples.

An isolated mapping of service IDs contains no tokens. It may remain in
the document for up to five minutes after the last read. **Stop**
invalidates it. Closing the popup ends further reads. Neither action
erases clipboard history. Clear the test clipboard and destination field
separately.

To uninstall, disable the extension in `chrome://extensions/`, choose
**Remove** and confirm. Verify the toolbar icon and extension card are
gone. Turn off Developer mode if you enabled it only for this check.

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

## Publishing the guide

Edit [the offline guide](public/guide.html) and its [stylesheet](public/guide.css)
to update both editions. The [site builder](scripts/build-pages.ts) links the
web edition to the sample-only demo and adds downloads, screenshot examples
and a [changelog](site/changelog.html). Keep the first changelog entry in
sync with the extension version.

With the project's Node version, `zip` and `unzip` installed, run the following
from the repository root.

```sh
npm ci
npx playwright install chromium
npm run build:pages
npm run test:pages
npm run preview:pages
```

Open the printed URL with the `/Auth-Token-Lab/` prefix. The build checks
both extension packages and captures the Labs UI in a fresh browser using
synthetic fixtures. The tests download both ZIPs and compare every file
with the corresponding build.

The [Pages workflow](.github/workflows/pages.yml) validates pull requests
that touch the site or its inputs. Changes on `main` deploy only `_site/`
after checks pass. To rebuild the current site manually, run **Actions →
Publish Auth Token Lab → Run workflow** on `main`. Keep **Settings → Pages
→ Source** set to **GitHub Actions**. The offline guide stays bundled in
each extension ZIP and never loads the hosted site.

## Experimental build

The [Labs build](#install) shows **Experimental** in the footer. Use a
separate folder for this build.

- **Compare** lets you select **Capture Before**, change an assignment
  under **Tokens** and select **Capture After** to see which services
  changed. A Demo exercise compares independent and shared refresh policies.
  See [ATL-026](docs/qa/ATL-026.md).

- **Inject** changes only synthetic Demo data. Choose **Session A → Expired**,
  select **Preview**, review the affected APIs and choose **Confirm**.
  Open **Compare** to see the automatic snapshots. You can also shorten
  expiry, simulate a malformed sample or remove the root `qa_session`
  cookie. **Restore** undoes the last confirmed change if the session
  still matches. Inject cannot change any page or browser credentials.
  See [ATL-027](docs/qa/ATL-027.md) and [ATL-028](docs/qa/ATL-028.md).

- **Generate tests** lets you select cases in order. Choose **Review selection**,
  select a Client, API or E2E evidence layer and review each proposed
  expectation against the project. Changing it resets confirmation.
  Use **Preview suite → Confirm copy** for JSON, Markdown, an AI prompt
  or a Playwright TypeScript draft. Pair the helper with exported JSON
  and a reviewed project fixture.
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
