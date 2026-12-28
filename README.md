# ![](public/icons/lab-32.png) Auth Token Lab

A report opens normally. When the session expires, the app asks the user
to sign in. Did the server keep the report private? Auth Token Lab helps
QA testers and developers compare the same action before and after a change
on their QA site and decide what evidence they still need. It also shows
the latest token each API was sent, on a tab you choose, with nothing to
paste and no change to the app.

[Download for Chrome](https://kostyrko.github.io/Auth-Token-Lab/#download) · [QA site checks and risks](#run-a-check-on-your-qa-site) · [Try the sample tutorials](https://kostyrko.github.io/Auth-Token-Lab/demo.html#example) · [Online guide](https://kostyrko.github.io/Auth-Token-Lab/)

## See the latest token each API was sent

**Why.** An app can replace its token without telling you. If you copy an
old one, you test the wrong permissions.

**What.** After you enable it, the extension reads the Bearer token from
the app's own requests in one tab. It keeps the newest one for each API.

**How.**

1. [Install the extension](#install) in a test profile. Sign in to your
   approved QA site with a test account and click the flask.
2. Check the site name at the top and turn on the **Token reading** switch
   below it. The switch is there in every view. The toolbar icon shows **ON**.
3. Use the app, then reopen the extension. The popup closes when you click
   the page, but reading continues. If no API appears, reload the page once.
4. Choose an API. Use **Copy token**, **Copy with Bearer** or **JWT
   claims**. The token can stay masked.
5. After the app gets a new token, choose **What changed since the last
   token?** or open **Recent token changes** for the last ten changes.
6. Turn **Token reading** off when you finish. This clears the tokens.

**More on the same card**

- **Get a new token** reloads the page and tells you whether the app sent a
  new token or the same one. The app decides. The extension can't sign in
  for you.
- **Copy as cURL → Copy template** leaves out the token and hides IDs, so it
  can go into a ticket. **Copy with token** repeats the exact path and must
  stay private. Check the method before you run it.
- **Copy with a keyboard shortcut** is off until you allow it in Chrome.
  Alt+Shift+C (Option+Shift+C on a Mac) then copies the latest token for the
  API you chose. The icon shows ✓ or !. Change the keys at
  `chrome://extensions/shortcuts`.
- **Copy new tokens automatically** is off until you turn it on for one API.
  Each new token the app sends there then goes to your clipboard, even when
  the extension window is closed. A repeat of the same token isn't copied.
  It replaces whatever you copied before. The icon shows **COPY** while it is
  on. It ends when you turn it off or turn off token reading. It waits during a pause.

| You see                                           | What it means                                                                                        |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Use this API on the site again before copying** | The page reloaded or reading was paused. The app may have a newer token. Repeat the action first.    |
| **Allow these API hosts**                         | The page calls an API on another address. Chrome needs your permission before tokens there are read. |
| **No Bearer token**                               | The app may sign in with cookies or another method for that API, or the data may be public.          |
| **Waiting**                                       | The tab is on another site, such as a sign-in page. Reading continues when it returns.               |

**Limits.** "Latest" means the last token this tab sent while reading was
on. It doesn't prove that the server accepted it. The extension can't see
tokens in cookies, WebSocket messages, embedded pages from another site or
requests made by the site's own service worker. It lists up to 20 APIs.
Captured tokens stay in Chrome's session memory until you turn reading off,
clear the session, close the tab or exit Chrome. With host access the session
can wait through sign-in. The next capture event or interaction checks for
an hour of inactivity. Clipboard copies and confirmed site changes can persist.
See [what the reader collects and keeps](https://kostyrko.github.io/Auth-Token-Lab/#reads).

## Find and change tokens the site saved

**Why.** An app may trust any token it finds in the browser. The server has
to check it. Replace a good token with a bad one and you see both reactions.

**How.**

1. In a **Separate window** open **Storage**. Under **Tokens saved by this
   site** choose **Find tokens**. This changes nothing. **Sent to Reports
   API** marks the saved token the app is using.
2. Choose **Include cookies** if you need them. Chrome asks first. This covers
   HttpOnly cookies, which page scripts can't read.
3. Open an entry and choose **Replace or remove**. Paste a token, reuse the
   latest token sent to an API, choose **The same token with a broken
   signature**, or remove it. **Review change** shows the difference first.
4. Choose **Reload the QA page** and repeat your action. A server should
   refuse a broken token.
5. Choose **Undo**, then **Finish**.

**These changes are real and can sign you out.** Use a test account. Undo
works until the app changes the same entry, you choose **Finish** or close
the tab, or an hour passes without opening the extension. The extension
can't see tokens in the page's memory. Partitioned cookies need Chrome 119 or later.
**Open or add an entry by name** opens any other entry or adds a new one.

**IndexedDB is read only.** Firebase and similar sign-in libraries keep their
tokens there. You can read, compare and copy them, but not change them. The
search covers up to 20 databases and 200 records in each store.

## Run a check on your QA site

[Install the extension](#install) in a test profile. Check the version in the footer.
This page describes **v0.8.0**. See the [privacy policy](site/privacy.html)
for what the extension reads, changes and retains.
Pick a repeatable action on an authorized QA page that stays open, such as
previewing a test report. Ask your team what the role should be allowed
to do and when access should end.

1. Open the report once. Click the flask, wait for the API list and choose
   **Separate window → Open window**. This keeps the original page linked.
2. In **Tokens → QA site checks**, select **Session expiry** and your
   Reports API. An API is a service your app calls to perform an action.
3. Shortly before the planned deadline, choose **Start baseline**.
   Open the preview once in the original tab. When the app finishes,
   choose **Check baseline**. This is your normal result.
4. Set **Expected app behavior** and wait for the agreed deadline.
   Choose **Start comparison**, repeat the action and choose **Check result**.
   Keep the page open and each phase and gap under five minutes.
5. Compare the request counts and available HTTP status codes. Choose
   **Observed app behavior**. Review the QA server record for that same
   action before choosing **Record server evidence (optional)**.
6. Read **Result of this check**. App behavior and Server protection have
   separate results. **Copy result summary** gives you text for a ticket
   without the site address, API names or tokens.

Open **How to run and judge this check** for the prerequisites, the
expected behavior, the evidence to keep and how to reset afterwards.

| Overall          | When                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------- |
| **PASS**         | The screen matched your expectation and your evidence shows the data stayed protected. |
| **FAIL**         | The screen differed, or your evidence shows the server released protected data.        |
| **INCONCLUSIVE** | Something is missing, most often the server evidence. Note who can confirm it.         |

The screen can match your expectation while the server outcome stays
**Pending**. An HTTP 200 might be a sign-in page. Confirm whether the
server sent protected data and whether the app already renewed the
session. See the [walkthrough](https://kostyrko.github.io/Auth-Token-Lab/#security) and [sample report](https://kostyrko.github.io/Auth-Token-Lab/#results).

## Which vulnerability does each check cover?

The checks help you verify a specific access rule. A mismatch is a reason
to investigate. It cannot identify the underlying defect by itself.

| Check                      | Possible risk                                   | What to verify                                                                                   |
| -------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Session expiry             | A session remains active too long               | Did the old session still grant access after its deadline?                                       |
| Shared sessions            | Inconsistent access rules across services       | Did each API enforce its own rule before and after the same change?                              |
| Access denied              | Missing authorization                           | Did the service withhold the restricted report from the test role?                               |
| Inconsistent authorization | Two features apply different permission rules   | Did both services give the same answer for the same role and data?                               |
| Session recovery           | Data released before valid renewal              | Was access restored before the server released protected data?                                   |
| Cookie lifetime            | Session lifetime exceeds policy                 | Which session was accepted after the expected cookie deadline?                                   |
| Invalid session state      | Improper authentication or trust in client data | Was the state actually invalid for this operation, and did the server refuse it?                 |
| Missing storage entry      | Protection depends on the browser alone         | After [confirmed removal](#test-a-missing-entry), did the app recover safely or ask for sign-in? |

**What changes on the page?** The comparison reads browser activity
while you use the app. Your QA environment supplies the role, session
condition and timing. The extension leaves the site's clock, cookies and
requests alone. **Storage → Remove entry** can delete one named local or
session storage entry after confirmation. [Tokens saved by this site](#find-and-change-tokens-the-site-saved)
can also replace, break or remove a token and undo it. Removal cannot test a value
that is still present but invalid.

**What uses examples?** The web demo, Simulator, Demo cookies and
Inject use examples or a local test clock. **Test this tab** lets you
inspect tokens you supply. Only **Latest token per API** reads tokens from
requests, and only on a tab you enable. See [what works, what is partial and
what is missing](docs/roadmap.md).

## More things to try

| What are you investigating?        | Where to start                                                  | What to look for                                                             |
| ---------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Download fails while viewing works | [Check a QA page](#check-a-qa-page)                             | Which API count increases when you click Download?                           |
| Your test client rejects a token   | [Copy a QA token for one API](#copy-a-qa-token-for-one-api)     | Check the selected API and whether the client adds `Bearer` for you.         |
| Access changed after sign-in       | [See the latest token](#see-the-latest-token-each-api-was-sent) | Which permissions, roles or dates changed in the new token?                  |
| You have two tokens to compare     | [Compare two JWTs](#compare-two-jwts)                           | Which permissions were added or removed, and which expiry moved?             |
| A viewer cannot download a report  | [Inspect a JWT](#inspect-a-token-without-assigning-an-api)      | Reading and downloading may require different permissions.                   |
| A user gets signed out early       | [Compare two expiry dates](#compare-cookie-and-token-expiry)    | A session cookie may expire while the token is still within its time window. |
| An app loses a saved session       | [Test a missing entry](#test-a-missing-entry)                   | Does the real app recover, ask for sign-in or show an error?                 |
| One service changes its token      | [Split a shared session](#try-demo)                             | Did the other services keep their original assignments?                      |
| A failure happens close to expiry  | [Check the exact second](#check-the-exact-expiry-boundary)      | Compare one second before expiry with the instant it expires.                |
| A request fails after sign-in      | [Rehearse a refresh](#rehearse-a-refresh-and-export-the-result) | Did the example retry once, ask for sign-in or time out?                     |

## Install

1. [Download the ZIP](https://kostyrko.github.io/Auth-Token-Lab/#download).
   If you already have the ZIP, extract it into a folder you can keep. Look for `manifest.json` inside.
   There is one download. It includes the [experimental tools](#experimental-tools).
2. In a separate Chrome test profile, open `chrome://extensions/`. Turn on
   **Developer mode**, choose **Load unpacked** and select the extracted folder.
3. In Chrome’s Extensions menu, pin **Auth Token Lab**. Look for a dark flask
   with a keyhole on a mint-to-blue hexagon. Click it to open the extension.
   The offline guide opens automatically on first install.
   To find it later, choose **Guide** or **? → Open guide**.
4. To update, replace the files in the original folder and click **Reload**
   on the extension card. Check the version in the footer.

Use an authorized QA site and tokens issued for your test account.
Keep tokens out of screenshots, bug reports and shared clipboards. The
extension works locally. The [web demo](https://kostyrko.github.io/Auth-Token-Lab/demo.html#demo)
uses built-in examples and has no access to your tabs.

## Check a QA page

Open a report in the app. Click the flask and wait for the API list.
An API is a service the page calls to carry out an action.

### Keep the API list open while you test

Choose **Separate window ↗ → Open window** before entering tokens.
Look for **Linked to original tab**. The window scans that page again and
stays linked when you switch tabs. The toolbar popup may stay open.
Each window has its own tokens, custom names, settings and history.

Note the Reports count, try **Download** on the original page and choose
**Refresh APIs**. A higher count means there was more activity for that
group. A count alone cannot show whether the download succeeded or which
token was used. Refreshing the list does not fetch new tokens. The top of
the window keeps showing the QA site and the API you chose.

If you see **Manual workspace**, open the toolbar again on your QA site.
If detection is paused, choose **Resume** first. If the original page
reloads, the window clears the tokens you pasted and shows **Disconnected
from the QA page**. Choose **Reconnect** to link the same tab and site
again. The window never switches to another tab by itself. For a different
page, open a new window from the toolbar there.

### Copy a QA token for one API

Use this for a token someone gave you, for example for another test account.
For the token the app sends, use [Latest token per API](#see-the-latest-token-each-api-was-sent).

Web and Reports may use different tokens. If your test client gets a
sign-in error, first check which token you gave it. **Last supplied by you**
shows when you saved that token here. Signing in again on the site does
not update it.

1. In **Tokens → Test this tab**, check the site and choose an API.
   Paste a token issued for your QA account and select **Save token**.
2. Check the API name and **Last supplied by you**. If it is a JWT, open
   **JWT claims** to see selected permissions and dates in UTC. For custom
   fields, choose [Show full JWT](#inspect-a-token-without-assigning-an-api).
3. Choose the copy format your test client expects. The value can stay masked.

   | Destination                   | Choose               | Example clipboard value |
   | ----------------------------- | -------------------- | ----------------------- |
   | Client adds the prefix        | **Copy token**       | `TEST_A`                |
   | Field expects the whole value | **Copy with Bearer** | `Bearer TEST_A`         |

4. Wait for the copy confirmation. If copying failed, the clipboard may still
   contain an older value. **Reveal** displays the token for ten seconds.
5. Choose **Replace token** to update only the selected API. Check that the
   other API still shows its original assignment.

To give several services the same token, go **Back to tokens → Add token**,
select the services and choose **Assign**. Check **Used by** before replacing
an assignment. Saving a token leaves the app's requests unchanged.

**Copy on save.** If you repeat this test often, choose a format under
**After saving** before you save. The default is **Don’t copy**. A successful
save remembers the choice for this API in this window and tries to copy
the new value. Wait for the confirmation before pasting. Choose **Turn off
copying on save** to stop. Clipboard history may retain earlier copies.

### Revisit an earlier token

If a download stops working after signing in again, compare the two QA
tokens. A missing permission or an earlier expiry gives you a lead.
Check the app's response and your team's server evidence before concluding
that access changed.

1. In **Test this tab**, turn on **Keep my last 10 test tokens** before
   saving. It starts off. Only future saves here enter the list.
2. Save both versions for the same API using **Replace token** for the second.
3. Open **Recent test tokens**. Choose the earlier entry by API and time.
   Each entry says whether the value changed or was saved again. With
   several APIs you can filter the list.
4. Check its **JWT claims**, copy it or choose **Compare with latest save**.
   **Remove from list** deletes one entry. The assignment stays in place.
5. Choose **Clear recent tokens** to empty the list and turn the option off.
   Current assignments stay available. **Stop testing** also clears the
   assignments and copy settings.

The list holds ten saves across all APIs in this window's memory. The oldest
entry drops off on the eleventh save. Closing the window or losing the
connection to the original page clears the list and copy settings.

### Read the API list

- **Unassigned** means you haven't linked a token. The user may be signed in.
- **Candidate** is an API shown by its address, such as `example.com/orders`.
  The address stops at the first word that names the service, so `/orders/7` and
  `/orders/8/items` share one row. `{id}` hides a number or private value, and
  everything after `?` is left out. A name in plain letters can still appear, so
  check before you share a screenshot. Use **Rename** to give it your own name.
- **Known prefix** means a path matched a naming rule such as `/api/reports`.
  Web, Management and Reports can appear separately on the same host. The
  address stays visible below the name.
- **No APIs** can mean the page has not made a request yet. Use a feature and
  try **Refresh APIs**. The scan considers fetch and XHR requests among the
  last 500 resource entries in the main page and shows up to 20 groups.
  Some pages restrict access. Use **Add service alias** for a manual label.

## Test a missing entry

**This test changes the site.** Removing an entry may sign you out or
delete a setting. Only proceed if you know how to reset your test. The
extension cannot undo removal here. For a change you can undo, and for
cookies, use [Tokens saved by this site](#find-and-change-tokens-the-site-saved).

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

## Compare two JWTs

A user could export reports yesterday and can't today. Choose **Tokens →
Inspect token → Compare two JWTs**. Paste a token from before the change and
one from after it, then choose **Compare tokens**. The result lists added and
removed permissions, scopes, roles and audiences and shows how far each date
moved. Both fields are cleared when the result appears. Values of other
claims stay hidden. The comparison doesn't check signatures, and only the
server decides what a token may do.

## Inspect a token without assigning an API

Choose **Tokens → Inspect token**. Paste your QA token on one line, up to
16 KiB, with or without a single `Bearer` prefix. Choose **Inspect**. The
inspector works even when API detection is unavailable. For a tutorial,
choose **Try example JWT** and find `reports:download` under **Permissions
& metadata**.

- **Permissions & metadata** decodes selected, unverified JWT fields
  locally. The view can show permissions, scopes (`scope` and `scp`),
  roles including realm and resource roles, audience, issuer, type and
  algorithm. It filters long or sensitive-looking entries and limits
  URLs to their origin. A missing field leaves access unknown. Only the
  server can confirm authorization. The lab cannot decrypt JWE or infer
  permissions from an opaque value.
- **Search and explain all claims** lists every field with a short
  explanation. Search for a word such as `role` or filter by group. Missing,
  passed and invalid dates also appear next to the countdown.
- **Show full JWT** displays the decoded header and payload of a JWT you
  supplied. Use it for fields your team defines, such as a project role.
  Check who can see your screen first. The fields may contain personal
  information. Choose **Hide full JWT** when done. They hide automatically
  after 30 seconds or sooner if you leave the view or switch windows.
  Decoding does not verify the signature or grant access.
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
All entries are synthetic. Demo never reads the site’s stored values.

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

Real tokens use plain labels: **Within the token’s time window**, **Not valid
yet**, **Expired**, **No expiry time** and **Invalid time fields**. In
**Settings**, **Expiry warning** sets the early warning and **Final warning**
the last one, one minute by default. Each token warns once per threshold
while the extension is open.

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
export previews and clears Compare snapshots, undo state and test selections.
It also clears recent tokens and resets both token settings. Current
assignments stay available. System clipboard copies remain.

**Clear session** also discards samples, mappings, captured tokens and
storage undo data. Closing the popup discards its manual assignments.
**Latest token per API** and **Tokens saved by this site** can stay active.
Turn off **Token reading** to end capture. Use **Undo** before **Finish** in
Storage if you want to reverse a change. Clearing data never rolls back edits.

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
`dist/` folder in Chrome.

The [manifest](public/manifest.json) requests `activeTab`, `offscreen`,
`scripting`, `storage` and `webRequest`. `storage` holds tokens in memory
only. `webRequest` reads request headers on a tab you enable. `offscreen`
lets the shortcut and automatic copy work. `cookies`, `clipboardWrite` and access to other
hosts are optional and Chrome asks you first. See the [privacy policy](site/privacy.html)
and [pilot scorecard](docs/pilot.md). This is a QA preview. Automated
checks do not cover the full native Chrome and two-person pilot.

- `npm run fixtures` starts two loopback applications. Open **Fixture A**
  or **Fixture B** from the printed links. Wait for readiness before
  clicking the toolbar icon. For A, click **Schedule A6 in 15s** before
  opening the popup, wait for the next step, then **Refresh APIs**.
  Press Ctrl+C to stop.
- Install Chromium once with `npx playwright install chromium`. Run
  `npm test` for the build and unit, UI, fixture and extension suites.
  Run `node scripts/check-time-mutation.ts` for the expiry regression
  check in a disposable copy.
- Check the [pilot scorecard](docs/pilot.md) for native toolbar tasks,
  independent reproduction and the release decision criteria.

## Publishing the guide

Edit [the offline guide](public/guide.html) and its [stylesheet](public/guide.css)
to update the packaged and web versions. The [site builder](scripts/build-pages.ts) links the
web edition to the sample-only demo and adds downloads, screenshot examples
and a [changelog](site/changelog.html). The website also serves the standalone
[privacy policy](site/privacy.html) at `./privacy.html`. Keep the first changelog entry in
sync with the extension version. The site builder also takes the headings
and numbered steps for JWT expiry and Shared tokens from the guide. Edit
those sections there to keep both tutorials in sync.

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
the extension package and generates five gallery images from the packaged
extension using synthetic data, a loopback fixture and a fresh Chromium
profile. The tests check the images, their guide links and every file in
the downloaded ZIP against the build.

The [Pages workflow](.github/workflows/pages.yml) validates pull requests
that touch the site or its inputs. Changes on `main` deploy only `_site/`
after checks pass. To rebuild the current site manually, run **Actions →
Publish Auth Token Lab → Run workflow** on `main`. Keep **Settings → Pages
→ Source** set to **GitHub Actions**. The offline guide stays bundled in
the extension ZIP and never loads the hosted site.

## Experimental tools

Find these next to **Export**. None of them changes your QA site.

- **Compare** lets you select **Capture Before**, change an assignment
  under **Tokens** and select **Capture After** to see which services
  changed. A Demo exercise compares independent and shared refresh policies.

- **Inject** changes only synthetic Demo data. Choose **Session A → Expired**,
  select **Preview**, review the affected APIs and choose **Confirm**.
  Open **Compare** to see the automatic snapshots. You can also shorten
  expiry, simulate a malformed sample or remove the root `qa_session`
  cookie. **Restore** undoes the last confirmed change if the session
  still matches. Inject cannot change any page or browser credentials.

- **Generate tests** lets you select cases in order. Choose **Review selection**,
  select a Client, API or E2E evidence layer and review each proposed
  expectation against the project. Changing it resets confirmation.
  Use **Preview suite → Confirm copy** for JSON, Markdown, an AI prompt
  or a Playwright TypeScript draft. Pair the helper with exported JSON
  and a reviewed project fixture.
  Missing adapters and unconfirmed expectations fail the draft.

Run `npm run test:project-fit` to check two disposable Playwright
projects offline. One already covers the boundary.
The other consumes the exported case through its existing Page Object.

## Icons

The keyhole represents authentication, the hexagon represents a token and
the flask represents the lab. Chrome uses the 16 and 32 pixel icons in the
toolbar. The extension, guide and online demo share the same artwork.

The four PNGs in `public/icons/` are included in the repository. To regenerate
them after changing [the SVG source](artwork/lab.svg), use `rsvg-convert` from
librsvg. The regular build does not require this tool.

```sh
for size in 16 32 48 128; do
  rsvg-convert --width "$size" --height "$size" artwork/lab.svg --output "public/icons/lab-$size.png"
done
```
