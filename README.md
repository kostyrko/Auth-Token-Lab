# Auth Token Lab

A report opens, but **Download** fails. Did the app call a different service?
Did the test token expire? Was the user allowed to download reports in the
first place? Auth Token Lab is a Chrome extension that helps QA testers
and developers check these questions one at a time.

[Download for Chrome · v0.4.0 ZIP](https://kostyrko.github.io/Auth-Token-Lab/downloads/auth-token-lab-0.4.0-mvp.zip) · [Try a two-minute example](https://kostyrko.github.io/Auth-Token-Lab/demo.html#example) · [Guide with screenshots](https://kostyrko.github.io/Auth-Token-Lab/) · [Changelog](https://kostyrko.github.io/Auth-Token-Lab/#changelog)

**New to tokens?** A token is a value an app presents to a service when it
asks to do something. A JSON Web Token (JWT) can list facts called _claims_,
such as a role or an expiry time. Try the example above with no installation.
Check the download permission, then move the test clock forward 30 minutes.

**Testing your own QA site?** [Install the extension](#install). Use the
existing site without changing its code or redeploying it. The extension
can count recent requests, organize test tokens you supply and remove
one storage entry after confirmation. It does **not** retrieve sign-in
tokens from traffic. **Latest** means the last sample you supplied for
that API in this window. [See the current limits and plan](docs/roadmap.md).

## Choose a test

| What are you investigating?        | Where to start                                                  | What to look for                                                             |
| ---------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Download fails while viewing works | [Check a QA page](#check-a-qa-page)                             | Which API count increases when you click Download?                           |
| Your test client rejects a token   | [Copy a sample for one API](#copy-a-sample-for-one-api)         | Check the selected API and whether the client adds `Bearer` for you.         |
| A viewer cannot download a report  | [Inspect a JWT](#inspect-a-token-without-assigning-an-api)      | Reading and downloading may require different permissions.                   |
| A user gets signed out early       | [Compare two expiry dates](#compare-cookie-and-token-expiry)    | A session cookie may expire while the token is still within its time window. |
| An app loses a saved session       | [Test a missing entry](#test-a-missing-entry)                   | Does the real app recover, ask for sign-in or show an error?                 |
| One service changes its token      | [Split a shared session](#try-demo)                             | Did the other services keep their original assignments?                      |
| A failure happens close to expiry  | [Check the exact second](#check-the-exact-expiry-boundary)      | Compare one second before expiry with the instant it expires.                |
| A request fails after sign-in      | [Rehearse a refresh](#rehearse-a-refresh-and-export-the-result) | Did the example retry once, ask for sign-in or time out?                     |

## Install

1. [Download the standard ZIP](https://kostyrko.github.io/Auth-Token-Lab/downloads/auth-token-lab-0.4.0-mvp.zip).
   Extract it into a folder you can keep. Look for `manifest.json` inside.
   The [Labs ZIP](https://kostyrko.github.io/Auth-Token-Lab/downloads/auth-token-lab-0.4.0-labs.zip) also includes [experimental tools](#experimental-build).
2. In a separate Chrome test profile, open `chrome://extensions/`. Turn on
   **Developer mode**, choose **Load unpacked** and select the extracted folder.
3. In Chrome’s Extensions menu, pin **Auth Token Lab**. The flask icon opens
   the extension. The offline guide opens automatically on first install.
   To find it later, choose **Guide** or **? → Open guide**.
4. To update, replace the files in the original folder and click **Reload**
   on the extension card. Check the version in the footer.

Use an authorized QA site, a disposable test account and synthetic samples.
Keep tokens out of screenshots, bug reports and shared clipboards. The
extension works locally. The [web demo](https://kostyrko.github.io/Auth-Token-Lab/demo.html#demo)
uses built-in examples and has no access to your tabs.

## Check a QA page

Open a report in the app. Click the flask and wait for the API list.
An API is a service the page calls to carry out an action.

### Keep the API list open while you test

Choose **Separate window ↗ → Open window** before adding samples.
Look for **Linked to original tab**. The window scans that page again and
stays linked when you switch tabs. The toolbar popup may stay open.
Each window has its own samples, custom names and history.

Note the Reports count, try **Download** on the original page and choose
**Refresh APIs**. A higher count means there was more activity for that
group. A count alone cannot show whether the download succeeded or which
token was used. Refreshing the list leaves your samples unchanged.

If you see **Manual workspace**, open the toolbar again on your QA site.
If detection is paused, choose **Resume** first. Reloading, navigating
away from, moving or closing the original tab ends the link. Open a new
window from the toolbar to reconnect.

### Copy a sample for one API

1. In **Tokens → Test this tab**, check the site and choose an API.
   Paste your team's test sample and select **Save token**.
2. Check the API name and **Last supplied by you**. If it is a JWT, open
   **JWT claims** to see selected permissions and dates in UTC.
3. Choose the copy format your test client expects. The value can stay masked.

   | Destination                   | Choose               | Example clipboard value |
   | ----------------------------- | -------------------- | ----------------------- |
   | Client adds the prefix        | **Copy token**       | `TEST_A`                |
   | Field expects the whole value | **Copy with Bearer** | `Bearer TEST_A`         |

4. Wait for the copy confirmation. If copying failed, the clipboard may still
   contain an older value. **Reveal** displays the sample for ten seconds.
5. Choose **Replace token** to update only the selected API. Signing in again
   on the site cannot update a manual sample. **Stop testing** clears all
   API assignments, aliases and tokens assigned in this window.

To give several services the same sample, go **Back to tokens → Add token**,
select the services and choose **Assign**. Check **Used by** before replacing
an assignment. Saving a sample leaves the app's requests unchanged.

### Read the API list

- **Unassigned** means you haven't linked a sample. The user may be signed in.
- **Candidate** groups unfamiliar request paths by origin. One label may cover
  multiple services. Use **Rename** when you can identify the service.
- **Known prefix** means a path matched a naming rule such as `/api/reports`.
  Web, Management and Reports can appear separately on the same host.
- **No APIs** can mean the page has not made a request yet. Use a feature and
  try **Refresh APIs**. The scan considers fetch and XHR requests among the
  last 500 resource entries in the main page and shows up to 20 groups.
  Some pages restrict access. Use **Add service alias** for a manual label.

## Test a missing entry

**This test changes the site.** Removing an entry may sign you out or
delete a setting. Only proceed if you know how to reset your test. The
extension cannot undo removal. Cookie exercises use Demo data only.

1. Open a protected report to confirm it works. Ask your team for the
   exact test key name, storage type and expected behavior.
2. In the linked **Separate window**, choose **Storage → Test a missing entry**.
   **Session storage** applies to this site in the original tab.
   **Local storage** can affect other tabs on the same site.
3. Enter the key name only. Set **Expected result**, for example **Asked to
   sign in**. Select **Preview**. Check the site, storage type and entry name.
4. Choose **Cancel** to leave the entry alone or **Remove entry** to delete it.
   The preview expires after 30 seconds. The check never reads the value,
   so it can miss an update to that value on the same page.
5. Try opening the report again. Choose **Observed result → Record result**.
   **Entry removed** confirms the setup. The app might still recover its
   session or display an error. Record what you saw in your test notes.

If the app redirects after confirmed removal, the separate window keeps
only the outcome choices for this check. Leaving Storage clears the result.
To reset the site, follow your team's recovery steps.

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

## Try Demo

Choose **Demo → Continue**. Under **Tokens**, Web API and Management
API share sample A. Reports API uses B. Switching modes clears the
current tokens, assignments and history.

Expand **Used by** in Session A. Choose **Change Management API → Only
Management API → Use sample C → Replace assignment**. Confirm that Web
still uses A, Management now uses C and Reports still uses B. This
exercise models a change to one service without touching the QA site.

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

| Button       | Test time | Expected result                |
| ------------ | --------- | ------------------------------ |
| **nbf − 1s** | T+4 s     | Too early to use               |
| **At nbf**   | T+5 s     | Within the token’s time window |
| **exp − 1s** | T+59 s    | Within the token’s time window |
| **At exp**   | T+60 s    | Expired                        |

Changing the test clock leaves the actual token unchanged. To try your own
values, select **Custom window**, enter seconds relative to T0 and
choose **Evaluate**. A missing expiry can leave the result **Expiry unknown**.

### Rehearse a refresh and export the result

Choose **Simulator → HTTP → Refresh succeeds → Run sequence**. Expect
one 401, one successful refresh and one successful retry. Compare with
**Refresh timeout**, which ends without a retry. A 401 alone cannot
prove expiry. A 403 alone leaves the cause unknown.

Read the result and the comparison separately. A timeout can match the
expected outcome even though renewal failed. Editing the expectation or
resetting the form does not record another attempt. Run the test again
to see a new result. **History** lets you review previous attempts.

To share the last simulation, open **Export**, choose **Preview JSON** or
**Preview AI prompt**, review it and click the matching copy button.
An edit or a 60-second timeout requires a fresh preview. No request goes
to an API or AI service. Server behavior requires separate evidence.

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
invalidates it. Closing either view ends reads from that view. Neither action
erases clipboard history. Clear the test clipboard and destination field
separately.

To uninstall, disable the extension in `chrome://extensions/`, choose
**Remove** and confirm. Verify the toolbar icon and extension card are
gone. Turn off Developer mode if you enabled it only for this check.

## Local checks

Developers can build from source with Node.js 26.14.0 and npm 11.21.3.
Run `npm ci`, `npm run check` and `npm run build`. Load the resulting
`dist/` folder in Chrome. For Labs, use `npm run build:labs` and `dist-labs/`.

The [manifest](public/manifest.json) requests only `activeTab` and
`scripting`. See [how the extension handles data](docs/qa/ATL-023.md)
and the [pilot scorecard](docs/pilot.md). This is a QA preview. Automated
checks do not cover the full native Chrome and two-person pilot.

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
both extension packages and captures the standard UI in a fresh browser using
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
