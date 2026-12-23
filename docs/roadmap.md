# Roadmap · Which token belongs to this API?

**Top priority for Auth Token Lab · Available in 0.7.0, pilot pending.** A tester enables the extension for the current tab on an authorized QA site, chooses an API, then reads the claims or copies the last token the app sent to that API. It works without pasting a token, changing the application or installing a site-specific integration. [How it works and what the evidence covers](decisions/ATL-034.md).

**Why this matters.** The app can renew a session and start using a different token while the page stays open. Someone investigating a failed download with an old copy would look at the wrong permissions.

**What is still unproven.** Automated tests use local pages and synthetic tokens. Nobody has recorded a run on a real QA site or a first-use pilot yet.

## Reference comparison

The comparison covers the local 0.7.0 build and the features advertised in the [Token Manager Pro 1.0.0 Chrome Web Store listing](https://chromewebstore.google.com/detail/token-manager-pro/ilcgdekeincbeeaekgbkhlaceaelbmef). We reviewed the listing without running the other extension. A status describes the feature in Auth Token Lab. It does not record a passed acceptance test.

| Token Manager Pro feature                                  | Status in Auth Token Lab | What a tester can do in 0.7.0                                                                                                                                                                                               |
| ---------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Automatic Bearer capture from outgoing requests            | **Available**            | Enable **Latest token per API** on one tab. See, copy and inspect the last Bearer token each API was sent. Other hosts need Chrome's permission. Page service workers, WebSockets and cookies are out of reach.             |
| Read tokens from local storage, session storage or cookies | **Available**            | Choose **Storage → Find tokens**. It finds JWTs and values with token-like names, also inside JSON. Cookies, including HttpOnly, need Chrome's permission. IndexedDB, page memory and partitioned cookies are out of reach. |
| Inject tokens into a site's storage                        | **Available**            | Replace, add, break or remove a token in local storage, session storage or a cookie after a review. Undo restores the exact previous value while the entry is untouched.                                                    |
| Ten most recently captured tokens                          | **Available**            | Open **Recent token changes** for the last ten changes across all APIs. Filter, compare with the latest and remove entries. The list of manual saves is separate and optional.                                              |
| Automatic clipboard copy                                   | **Available**            | Off by default. Turn on **Copy new tokens automatically** for one API, and each new token the app sends there goes to the clipboard. **After saving** does the same for tokens you paste, per API.                          |
| Local JWT decoding                                         | **Available**            | Read a captured or supplied JWT, search and explain its claims and compare two JWTs. The viewer does not verify signatures or access.                                                                                       |
| Expiration status, countdown and alerts                    | **Available**            | See the countdown and up to two warnings per token while the extension is open. There are no background alerts.                                                                                                             |
| Toolbar access, offline use and three themes               | **Available**            | Open the popup, work locally and choose System, Light or Dark.                                                                                                                                                              |
| Local storage of tokens and settings                       | **Different by design**  | Captured tokens stay in Chrome's session memory until you stop, close the tab or leave the site. Tokens you paste stay in one window. Nothing is written to disk. Persistent storage is outside the current plan.           |

### Requirements beyond the listing

- **Auth Token Lab requirements.** Explicit opt-in for one tab, a separate latest token for each API, no application changes and the same captured tokens in the popup and separate window. The listing does not establish those guarantees. Tokens you paste stay in the window where you pasted them.
- **Other reference.** The supplied screenshots show **Bearer Token Grabber**. Quick copy by keyboard, **Copy as cURL** and **Get New Token** come from those screenshots. The first two are **available**. The third is **partial**. **Refresh APIs** only updates the service list.
- **Existing QA tools.** The [eight site checks](qa/site-checks.md#choose-a-check), guided exercises and **Compare** address separate testing needs. They do not close any missing or partial feature above.

### How to read each feature

| Group                    | Features                                                                                                                                                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Available**            | Latest token per API, recent changes, saved tokens in storage and cookies with replace and undo, copy shortcut, automatic copy, cURL, claim search, JWT comparison, expiry warnings, API detection, linked window with reconnect, three themes |
| **Partial**              | **Get a new token**, which reloads the page and reports the result but can't sign in or force a renewal                                                                                                                                        |
| **Missing**              | Tokens in IndexedDB, page memory, partitioned cookies, WebSocket messages or added by the site's service worker                                                                                                                                |
| **Tutorial only**        | Demo sessions and cookies, Simulator, Inject                                                                                                                                                                                                   |
| **Needs a QA condition** | Session expiry, recovery, restricted roles, invalid sessions, cookie lifetime. Your team supplies the condition and the server evidence. The extension measures and records what you observe                                                   |

## Release checks and remaining work

| Work                                                    | Current assessment                                                                                                                                      | Evidence still needed                                                                                                                           |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| ATL-034–037 · Source, API selection and separate window | **Implemented, acceptance pending.** Local browser tests pass for capture, selection, copy, claims, pause, reload and both views.                       | A recorded run on an unmodified QA site, Chrome's permission prompt in a regular profile and the P7 acceptance cases.                           |
| ATL-038–039 · Recent tokens, warnings and copy          | **Implemented, acceptance pending.** Recent changes, two warnings, copy on save, the shortcut, automatic copy, cURL and the check for a new token work. | QA-55 to QA-57, and the shortcut pressed on a real keyboard after Chrome's prompt.                                                              |
| ATL-040–041 · Site behavior                             | **Implemented, acceptance pending.** Find, replace, break, remove and undo work for storage and cookies. Site checks compare before and after.          | QA-58 to QA-60 on a control app. The server decision always needs outside evidence.                                                             |
| ATL-042 · First-use pilot                               | **Pending.** No completed pilot for this workflow.                                                                                                      | Two testers, including someone new to QA, should be able to explain the source, selected API, expiry and any missing evidence without coaching. |

For the existing workflows, see the [linked-window tests](../tests/extension/separate-window.spec.ts), [JWT inspection tests](../tests/extension/inspection.spec.ts) and [recent-token tests](../tests/unit/recent-tokens.test.ts). The [capture tests](../tests/extension/latest-tokens.spec.ts) use local pages and synthetic tokens. Passing them does not replace the pilot or a run on a real QA site.

## What you can test today

- **Which token did the app send to Reports?** Use [Latest token per API](../README.md#see-the-latest-token-each-api-was-sent) to copy it, read its claims or see what changed since the last one.
- **Did the service protect the report?** Use [QA site checks](qa/site-checks.md) to compare one action on a real QA page before and after the test condition. The app supplies that condition. The extension measures new request counts and available HTTP codes, compares the screen with the tester’s expectation and lets the tester record independent evidence. Missing evidence stays pending.
- **Which risk does each check cover?** The [eight-check guide](qa/site-checks.md#choose-a-check) maps session expiry, shared sessions, restricted roles, inconsistent authorization, recovery, cookie lifetime, invalid state and storage removal to the behavior and evidence to verify.
- **Which services did the app call?** [Separate window](../README.md#keep-the-api-list-open-while-you-test) checks the original tab again. Switching tabs leaves the target alone. Each window has its own QA tokens, settings and history.
- **Which token did I save for Reports?** [Test this tab](../README.md#copy-a-qa-token-for-one-api) shows the selected API, source, time supplied, expiry and both copy formats. Replacing Reports leaves Web alone. **After saving** optionally copies the new value for that API.
- **Did my role change?** Turn on [Recent test tokens](../README.md#revisit-an-earlier-token) to keep the last ten saves in memory. Open **JWT claims** on a saved token for common permissions and dates. **Show full JWT** reveals custom fields for 30 seconds. Only the server can establish which access it granted.
- **What happens when the app loses a setting or session entry?** [Storage](../README.md#test-a-missing-entry) previews and removes one named local or session storage entry on the QA site after confirmation. The tester records the observed behavior. A sign-in redirect disconnects the page but leaves the outcome choices available in that view.
- **What should I expect?** Simulator, History and Export distinguish what happened in an exercise from whether it matched the expectation. **Compare** shows what changed between two snapshots, and **Generate tests** prepares a test plan.

Use synthetic tokens and loopback fixtures for automated regression tests. Use approved QA accounts for site checks. Exclude token values, claims, site identifiers and storage names from shared reports. See the [privacy checks](qa/ATL-023.md) and [storage decision](decisions/ATL-029.md).
