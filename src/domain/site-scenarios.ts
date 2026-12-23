// Defensive checks that use normal app behavior and a condition the QA team approved.
// None of them forges a token, guesses an account or sends a request of its own.
export type Scenario = {
  name: string;
  /** Why it matters, in one sentence. */
  risk: string;
  /** The defect or weakness it can reveal. */
  finds: string;
  needs: string[];
  /** What to do between the baseline and the comparison. */
  change: string;
  expected: string;
  verify: string;
  pass: string;
  fail: string;
  unclear: string;
  evidence: string[];
  restore: string;
};

const commonEvidence = [
  "QA build, test role, date and time zone",
  "The action, and what the screen showed before and after",
  "Request count and HTTP codes shown here",
];

export const scenarios: readonly [Scenario, ...Scenario[]] = [
  {
    name: "Session expiry",
    risk: "A session could stay active beyond its allowed lifetime.",
    finds:
      "Insufficient session expiration (CWE-613). Someone using a shared or stolen session keeps access for too long.",
    needs: [
      "The session lifetime from your QA plan",
      "A test account whose session ends within about five minutes",
      "To know whether the app may renew the session by itself",
    ],
    change:
      "Wait for the expiry time in your QA plan. Choose a session near that time. The site clock keeps running normally.",
    expected:
      "After the deadline the app asks to sign in, or renews the session if your plan allows it. The server stops accepting the old session.",
    verify:
      "Check whether the server ended the old session. A later success could belong to a renewed session.",
    pass: "The server refused the old session after the deadline.",
    fail: "The server still released protected data for the old session after the deadline.",
    unclear:
      "The session was renewed, the page used cached data, or nobody confirmed what the server did.",
    evidence: [
      ...commonEvidence,
      "Planned deadline and the token’s expiry time",
      "Server record that shows which session was accepted",
    ],
    restore: "Sign out and sign in again with the test account.",
  },
  {
    name: "Shared sessions",
    risk: "Services could apply different rules to the same session.",
    finds:
      "Inconsistent session enforcement. One service can keep accepting a session that another already ended.",
    needs: [
      "Two APIs that the page uses with the same sign-in",
      "The rule for each API. They may be allowed to differ",
      "An approved way to end the session, such as Sign out in another tab",
    ],
    change:
      "Wait for the approved session change in your QA scenario. Keep both services on the same page.",
    expected: "Each service follows its own documented rule after the session changes.",
    verify:
      "Compare each service with its own access rule. Ask which session each service accepted. Matching codes cannot prove that they shared a token.",
    pass: "Both services acted as their rules say, confirmed for the same session.",
    fail: "One service still released protected data after its rule says the session ended.",
    unclear:
      "The services used different tokens, one renewed its session, or the rules are not written down.",
    evidence: [
      ...commonEvidence,
      "Whether both APIs were sent the same token",
      "Server record for each service",
    ],
    restore: "Sign out everywhere, then sign in again with the test account.",
  },
  {
    name: "Access denied",
    risk: "Missing authorization could let someone use a feature outside their role.",
    finds:
      "Missing authorization (CWE-862). The screen hides a feature but the server still allows it.",
    needs: [
      "A test account that has the role, and an approved way to restrict it",
      "The list of actions the restricted role must not perform",
      "Made-up data that is safe to view",
    ],
    change:
      "Use the restricted state provided by your QA team for this action. Keep the original document open.",
    expected: "The server withholds the data or refuses the change for the restricted role.",
    verify:
      "Check that the server withheld the protected data or prevented the change. A hidden button alone only shows what the interface did.",
    pass: "The server refused the action for the restricted role.",
    fail: "The server returned protected data or made the change for the restricted role.",
    unclear:
      "The button disappeared, so no request reached the server, or the role change was not confirmed.",
    evidence: [
      ...commonEvidence,
      "Roles and permissions declared in each token",
      "Server decision for the restricted role",
    ],
    restore: "Ask your QA team to restore the role, then sign in again.",
  },
  {
    name: "Inconsistent authorization",
    risk: "Two paths to the same data could apply different permission rules.",
    finds:
      "Incorrect authorization (CWE-863). One API checks the permission and another one returns the same data without it.",
    needs: [
      "Two APIs or screens that show the same protected data, for example a list and an export",
      "One test role and the documented rule for that data",
      "A normal way to use both in the app",
    ],
    change:
      "Use the same restricted role for both features. Repeat each one once through the normal screens.",
    expected: "Both features give the same answer for the same role and the same data.",
    verify:
      "Compare the two server decisions for the same role and record. Different HTTP codes can still both be refusals.",
    pass: "Both APIs applied the documented rule.",
    fail: "One API released data that the other correctly refused for the same role.",
    unclear:
      "The two features show different data, used different tokens, or one made no new request.",
    evidence: [
      ...commonEvidence,
      "Whether both APIs were sent the same token",
      "The rule, and the server decision for each API",
    ],
    restore: "Ask your QA team to restore the role, then sign in again.",
  },
  {
    name: "Session recovery",
    risk: "The app could release data before a valid session is restored.",
    finds:
      "Access before reauthentication, or a user who loses work because the app fails to renew.",
    needs: [
      "The renewal point from your QA plan",
      "To know what the user should see while the app renews",
    ],
    change:
      "Use the normal renewal point in your QA plan. Wait until just before the app needs to renew its session.",
    expected:
      "The app renews first and then completes the action, or asks to sign in. It doesn’t show data in between.",
    verify:
      "Check the server record for a valid renewal before access resumed. Several HTTP codes alone cannot identify a refresh or retry.",
    pass: "The server released data only after a valid renewal, and the action finished once.",
    fail: "Data was released before renewal, or the action ran twice or was lost.",
    unclear: "You can’t tell whether the request was a renewal, a retry or a background call.",
    evidence: [
      ...commonEvidence,
      "Whether the API was sent a new token after recovery",
      "Server record with the order of renewal and access",
    ],
    restore: "Sign in again if the session did not recover.",
  },
  {
    name: "Cookie lifetime",
    risk: "A browser session could outlast the intended sign-in period.",
    finds:
      "A session lifetime that exceeds policy, or an app that breaks when its cookie ends first.",
    needs: [
      "The cookie lifetime your team expects",
      "The server session lifetime, which can be different",
      "A test account signed in near the deadline",
    ],
    change:
      "Wait for the cookie deadline specified by your QA team. This check observes the app without reading or editing cookies.",
    expected: "After the deadline the app asks to sign in or follows the documented renewal.",
    verify:
      "Verify which session, if any, the server accepted after the deadline. The result cannot establish when a cookie expired.",
    pass: "The server accepted no session past its allowed end.",
    fail: "The old session still worked on the server after the policy says it ended.",
    unclear: "The app renewed the session, or only the cookie date is known.",
    evidence: [
      ...commonEvidence,
      "Expected cookie lifetime and planned deadline",
      "Server session end time. In your browser’s developer tools you can read the cookie’s own expiry date",
    ],
    restore: "Sign out and sign in again with the test account.",
  },
  {
    name: "Invalid session state",
    risk: "A server could trust invalid client data.",
    finds: "Improper authentication (CWE-287) or protection that exists only in the browser.",
    needs: [
      "A QA setup in which your team confirms the session is present but invalid",
      "The expected behavior for that state",
    ],
    change:
      "Use your team’s approved invalid-state test setup on the same page. Or go to Storage, choose Tokens saved by this site, and use The same token with a broken signature. Removing an entry is a different test.",
    expected: "The server withholds protected data until a valid session exists.",
    verify:
      "Confirm the server evaluated the invalid state and withheld protected data. A sign-in prompt alone leaves the server outcome pending.",
    pass: "The server evaluated the invalid session and refused it.",
    fail: "The server released protected data for the invalid session.",
    unclear: "Your team can’t confirm that the state was invalid, or no request was sent.",
    evidence: [...commonEvidence, "Confirmation of the invalid state", "Server decision"],
    restore:
      "Choose Undo in Storage if you broke the token there. Otherwise ask your QA team to reset the test setup.",
  },
  {
    name: "Missing storage entry",
    risk: "The app could rely on a browser entry alone to protect data.",
    finds: "Client-side enforcement (CWE-602), or an app that breaks instead of asking to sign in.",
    needs: [
      "The exact name of one approved storage entry",
      "A disposable browser profile and test account",
      "An agreed way to reset the app",
    ],
    change:
      "Storage can remove one named entry from the QA site after confirmation. It may sign you out. Tokens saved by this site can undo a removal. Test a missing entry can’t.",
    expected:
      "The app recovers its session or asks to sign in. It doesn’t show protected data without a session.",
    verify:
      "Check whether the app recovered or asked for sign-in. Verify the server decision independently.",
    pass: "The app recovered or asked to sign in as planned, and the server kept checking access.",
    fail: "Protected data was available without a valid session, or the app stayed broken.",
    unclear: "A valid cookie session still existed, so continued access may be correct.",
    evidence: [
      "Storage type and entry name, never its value",
      "Expected and observed behavior",
      "Server decision for the same action",
    ],
    restore:
      "Choose Undo if you used Tokens saved by this site. Otherwise reload and sign in again, or follow the reset agreed with your team.",
  },
];

export type Verdict = "PASS" | "FAIL" | "INCONCLUSIVE";

/** Any failure decides. A pass needs both the screen and the server. */
export function overall(app: Verdict, server: Verdict): Verdict {
  if (app === "FAIL" || server === "FAIL") return "FAIL";
  return app === "PASS" && server === "PASS" ? "PASS" : "INCONCLUSIVE";
}
