# QA site checks

**A viewer opens a sample report. The session expires. Can the viewer still
open it?** Run the same action twice and record what the app showed, what
the browser saw and what the server actually allowed. Each answers a
different question.

Use the Chrome extension on an approved QA site with a disposable test
account and made-up data. Pick a repeatable action that stays on the page,
such as opening a report preview. An **API** is a service the page calls
to perform that action. A **session** keeps the user signed in.

## Run a comparison

1. **Agree on the rule.** Check the test plan for the role, allowed action,
   expected change and timing. Decide whether the app may restore access
   automatically. Your team provides the test condition. The
   comparison leaves the clock, cookies and requests alone.
2. **Connect the page.** Use the feature once in the original tab. Click the
   Auth Token Lab icon (the flask with a keyhole) in Chrome’s toolbar and
   wait for the API scan.
   Choose **Separate window → Open window**. Look for **Linked to original tab**.
3. **Choose the test.** Open **Tokens → QA site checks** in the new window.
   Select a **Check** from the table below. For **Missing storage entry**,
   choose **Open Storage** and follow the
   [separate steps](#test-a-missing-storage-entry) instead.
4. **Select the detected API.** For **Shared sessions** and **Inconsistent
   authorization**, choose a different **Second API** too. If a service is missing, use its feature once,
   choose **Back to tokens → Refresh APIs** and reopen **QA site checks**.
   For an expiry or recovery check, you can enter the **Planned deadline**
   in local time. This compares your timing with the QA plan. It cannot
   establish the actual server expiry.
5. **Establish the baseline.** Choose **Start baseline**. Wait for **Try
   the normal action now**. In the original tab, perform one action per
   selected API. Wait for the app to finish, then choose **Check baseline**.
   Confirm the expected starting behavior. If an API shows no activity,
   check the selected services and use **Retry baseline**.
6. **Compare.** Set **Expected app behavior** for each service, then wait
   for the approved condition. Choose **Start comparison**.
   At **Repeat the action now**, repeat each exact action once in the
   original tab. Wait for the app to finish, then choose **Check result**.
   Choose **Observed app behavior** for each API and compare the screen
   with the expectation. Write down the **Before** and **After** results.
   Leaving the view clears them.

**Keep each measurement and the gap between them under five minutes.**
That limit belongs to the tool. Use the actual expiry or renewal schedule
from your QA plan. For a fixed expiry, start shortly before it. If the
required idle period is longer, ask for a suitable QA setup or leave the
comparison pending. A baseline action can restart an idle period.

Switching tabs is fine. A reload or redirect to a new page ends the check
and clears the browser observations. Record any sign-in screen you saw.
Choose **Reconnect** in **Tokens** when the same site is back, then repeat
the check from the baseline.

**Optional token evidence.** Before you start, enable **Tokens → Latest token
per API → Enable on this tab**. The result then says whether each API was sent
the same token or a new one after the change. A new token suggests that the
app renewed the session. A `2xx` answer to a token past its expiry time is
marked for review. Check the server clock first, because the comparison uses
the clock of your computer.

## Choose a check

Every check in the extension has a section called **How to run and judge this
check**. It lists what the check can find, what you need, the test condition,
the expected behavior, when to choose PASS, FAIL or INCONCLUSIVE, the evidence
to keep and how to reset afterwards.

| Check                          | Possible weakness                                            | Approved test condition                                                                                  | What to verify                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Session expiry**             | Insufficient session expiration                              | Open the preview before and after the planned session end.                                               | The expired session should no longer grant access. Check whether a valid new session existed before the report opened.                             |
| **Shared sessions**            | Inconsistent session enforcement across services             | Open the overview and the report once each. Repeat in the same order after the planned session change.   | Check each service against its own policy. They may expire together or independently. Matching results cannot establish that they share a sign-in. |
| **Access denied**              | Missing authorization (CWE-862)                              | Use the approved role test. Compare the same action first as an allowed user, then as a restricted user. | The restricted role should receive no protected report. If the button disappears, record that and stop. The server decision remains unknown.       |
| **Inconsistent authorization** | Incorrect authorization (CWE-863)                            | Use one restricted test role for two features that show the same protected data.                         | Both services should apply the documented rule. Two different HTTP codes can both be refusals.                                                     |
| **Session recovery**           | Access before successful reauthentication                    | Repeat the action at the planned renewal point.                                                          | If renewal is allowed, the report may open after recovery. Confirm whether access was restored before the server released data.                    |
| **Cookie lifetime**            | Session lifetime exceeds policy                              | Compare behavior around the expected cookie end time supplied by the team.                               | Check the actual server session deadline and any renewal separately. The extension cannot confirm a real cookie’s expiry.                          |
| **Invalid session state**      | Improper authentication or client-side enforcement (CWE-602) | Use a QA setup where the team confirms that the session is still present but invalid.                    | The server should withhold the report until valid recovery. If the team cannot confirm the state, leave this check pending.                        |
| **Missing storage entry**      | Client-side enforcement (CWE-602)                            | Follow the procedure below for one approved entry.                                                       | Confirm the expected screen behavior. A missing entry can coexist with a valid server session.                                                     |

## Use a broken or replaced token

For **Invalid session state** you need a token that is present but not valid.
Go to **Storage → Tokens saved by this site → Find tokens**. Open the entry
marked **Sent to** your API. Choose **Replace or remove → The same token with a
broken signature → Review change → Replace token**. Reload the QA page and
repeat the action. The server should refuse it.

You can also paste a token from another test account to check a restricted
role. Choose **Undo** when you finish. A reload ends a running comparison, so
write down the baseline first.

## Test a missing storage entry

**Remove entry deletes one real item and can sign you out.** Use a disposable
browser profile. Agree on a reset procedure with your team first. Closing
the extension cannot undo removal.

1. Confirm the protected action works. Choose **Open Storage** and find
   **Test a missing entry**.
2. Select **Session storage** for the original tab or **Local storage** for
   data shared across tabs on the same site. Enter only the approved
   **Entry name**. Never paste the value.
3. Choose the **Expected result** from the test plan. Select **Preview**.
   Check the site, storage type and name. If the entry is missing, verify
   the setup. If anything differs, cancel.
4. If all three match, confirm **Remove entry** within 30 seconds. The
   preview checks the name only. If the page might have updated the value,
   cancel and check again.
5. After **Entry removed**, repeat the same action. Choose the **Observed result**
   and click **Record result**. A sign-in redirect disconnects the page but
   leaves the fixed result choices available in this view. Note the result
   before leaving and follow the agreed reset procedure.

## Read the evidence

**On screen** — Describe the visible result. An old report can remain
visible on the page. A sign-in prompt tells you what the user saw.

**In the browser** — The comparison counts new background requests
(`fetch` or XHR) per selected API and phase. It shows up to ten HTTP
response codes in request start order. These checks capture no credentials,
cookies or response bodies.

- **Inconclusive** can mean that other activity added calls, a code was
  unavailable or one label covered several services. A cached report
  might open without a new request.
- **Check unavailable** means the measurement could not finish. Confirm
  the original page and use **Back to tokens → Refresh APIs** to restart.

A `200` could accompany a sign-in page. A `401` or `403` can indicate
refusal. The codes alone cannot identify the sign-in used, establish
renewal or tell you whether the server sent protected data. [HTTP status code definitions](https://www.rfc-editor.org/rfc/rfc9110.html#section-15)

**On the server** — Ask for a trusted QA report covering the same action,
service, role and time. Confirm the session state, whether the server sent
the protected data and whether a valid session had already been restored.

Use **Record server evidence (optional)** only if the server should
withhold data for this role or invalid session. Under **Independent QA evidence**,
choose the matching finding. This is your manual assessment.
For **Access denied**, use the role-specific choices **Data withheld for
restricted role** or **Data released to restricted role** only after
confirming the role and server decision. An uncertain result stays pending.
The session checks use the choices below.

| Your selection                    | Meaning for this action                                                                        |
| --------------------------------- | ---------------------------------------------------------------------------------------------- |
| **No evidence or unclear**        | **Pending**. The report is missing or cannot establish what happened.                          |
| **Evidence only after recovery**  | **Pending**. The earlier decision is unknown. Successful access after recovery may be correct. |
| **Data withheld before recovery** | The evidence matches the expected denial for this action.                                      |
| **Data released before recovery** | The evidence conflicts with the expected denial. Ask the team to review the discrepancy.       |

## Decide PASS, FAIL or INCONCLUSIVE

**Result of this check** combines what you recorded. The extension never
decides from an HTTP code alone.

| Line                  | PASS                                       | FAIL                                      | INCONCLUSIVE                                             |
| --------------------- | ------------------------------------------ | ----------------------------------------- | -------------------------------------------------------- |
| **App behavior**      | The screen matched the expectation you set | The screen differed from it               | You set no expectation or recorded no observation        |
| **Server protection** | Your evidence shows the data was withheld  | Your evidence shows the data was released | No evidence, unclear evidence or evidence after recovery |
| **Overall**           | Both lines are PASS                        | Either line is FAIL                       | Anything else                                            |

INCONCLUSIVE is an honest result. Write down what is missing and who can
confirm it. **Copy result summary** creates text for a ticket. It has the
check, times, counts, HTTP codes and results. It leaves out the site address,
API names and tokens.

## Name the possible risk

These terms help describe what needs investigation. The extension cannot
diagnose a vulnerability.

- **Insufficient session expiration** means an old session remains usable
  past the agreed deadline. Check for legitimate renewal and distinguish
  browser cookie lifetime from server session lifetime. [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#session-expiration)
- **Client-side enforcement** means the server relies on the browser to
  enforce a protection. A hidden button or sign-in screen alone cannot
  establish this cause. [MITRE CWE-602](https://cwe.mitre.org/data/definitions/602.html)
- **Incorrect authorization** means a service checks access but applies the
  wrong rule. Two features that treat the same role and data differently are
  a reason to look for it. [MITRE CWE-863](https://cwe.mitre.org/data/definitions/863.html)
- **Missing authorization** means a service skipped a required permission
  check. Confirm the access rule and the service’s decision for this
  action before suggesting a cause. [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html#validate-the-permissions-on-every-request) and [MITRE CWE-862](https://cwe.mitre.org/data/definitions/862.html)

## Report template

Use test labels and short summaries. Omit credentials, storage values,
private URLs, response contents and personal data.

> **Example** — The session was due to end at 10:30 UTC. At 10:29 the
> preview opened and Reports showed one HTTP 200. At 10:31 the page showed
> a sign-in prompt and Reports showed one HTTP 200. The screen matched the
> plan. Server outcome remains **Pending** until the team confirms what
> the server sent for the second action.

| Field           | Fill in                                                                               |
| --------------- | ------------------------------------------------------------------------------------- |
| Setup           | QA build, date and time zone, test role, check and API names                          |
| Rule            | Expected behavior, approved condition, deadline and allowed recovery                  |
| Action          | Exact normal steps for each service                                                   |
| Baseline        | Time, visible outcome, request count and available codes per API                      |
| Comparison      | Time, visible outcome, counts and codes, any gaps or disconnects                      |
| Storage case    | Storage type, whether removal was confirmed, expected and observed behavior           |
| Server evidence | Approved report reference, session state, decision and recovery order, or **Pending** |
| Follow-up       | What differs from the plan, what remains unknown and who can confirm it               |
