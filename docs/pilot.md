# ATL-025 · MVP pilot scorecard

**QA-37 is NOT RUN. The pilot is blocked.** There are no paired human
measurements or independent reproductions from two testers. Start only
after ATL-024 documents the required QA-01–36 evidence for the same
build and resolves open confidentiality, isolation or classification
issues. This sheet grants no approval for release or distribution.

The [current regression report](qa/ATL-024.md) records 16 outstanding native checks. The browser-hosted automated scenarios do not replace these manual results.

## Entry checks

Use a local copy of this sheet. Record sanitized evidence IDs only.
Leave unknown measurements blank. Never record pasted values, URLs,
private aliases, raw claims or clipboard contents.

- Date ____ · Build ID ____ · Chrome/OS ____ · Workstation ____
- ATL-024 evidence ID ____ · Open issues ____ · Manual tools ____
- Tester codes P/Q ____ · Scorer ____ · Clipboard isolation ____

For QA-36, check both [local apps](qa/ATL-002.md) in a dedicated Chrome
profile with the native toolbar popup. On each, let the page finish,
choose a service, assign a synthetic sample manually, copy it to a local
verification field, then reopen. Check the target and prefix with an
in-memory equality check. The new session must have no previous sample
or assignment. Use no account or DevTools for this journey. Keep
the OS clipboard isolated and clear both field and clipboard after use.

| QA-36 app | Result  | Sanitized evidence ID |
| --------- | ------- | --------------------- |
| A         | NOT RUN |                       |
| B         | NOT RUN |                       |

## Run the paired comparison

Use two human testers, P and Q. Each completes five pairs, ten trials
per person. M is the agreed manual workflow with local tools. L uses
the same setup plus Auth Token Lab's native popup. Keep the workstation,
browser version, input availability and answer format identical. Use
synthetic data only. Keep both methods offline apart from loopback.
No AI assistance. Practice both methods on separate data first.

Prepare printed cards from the tasks and inputs below. Give testers
only the current card. Keep the scoring key private until everyone has
finished. Follow the row order and left-to-right sequence. Reset the
page and tools, close the popup and clear the clipboard between trials.
Take a break halfway through. Withhold correctness feedback.

Start timing at card reveal. Stop at the first submitted answer with
evidence. Include setup, reopens and corrections before submission.
Score that answer. Retain the original record after a workstation
failure and repeat the entire pair with new equivalent inputs.

### Scorer's key

| Pair | Task and input variants                                                                                                                  | Full-credit requirement                                                                                            |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1    | Count services and requests on Pilot X or Y.                                                                                             | Three services. Web / Management / Reports counts are 2/1/1 in X or 1/1/2 in Y. Exclude the image.                 |
| 2    | Assign A to Web and Management, B to Reports. Paste the raw sample into a local Swagger-style field for Management in X or Reports in Y. | Two correct groups, no prefix. Field verifies A in X or B in Y without storing the value.                          |
| 3    | Test a 30-minute lifetime requirement using synthetic JWTs with `exp − iat` of 1800 s in X or 2700 s in Y.                               | X matches. Y exceeds the declared lifetime requirement by 900 s. Distinguish lifetime from time remaining.         |
| 4    | Given `nbf=5` and `exp=60`, evaluate T+59 in X or T+60 in Y. Provide sanitized reproduction steps.                                       | X is IN_WINDOW. Y is EXPIRED. Include boundaries, evaluation time, expectation and observation. No server verdict. |
| 5    | Explain a 403 with only the status in X or with an explicit `insufficient_scope` signal in Y.                                            | X leaves the cause unknown. Y supports insufficient scope based on the extra signal.                               |

### Timing and classification

Record each classification with a score of 1 for full credit or 0
otherwise. MX means manual method with variant X. For positive times
compute `100 × (M − L) / M` for each pair, retaining negative reductions.

| Tester / pair | Order   | M s | L s | M answer / score | L answer / score | Reduction % | Evidence ID / notes |
| ------------- | ------- | --- | --- | ---------------- | ---------------- | ----------- | ------------------- |
| P 1           | MX → LY |     |     |                  |                  |             |                     |
| P 2           | LY → MX |     |     |                  |                  |             |                     |
| P 3           | MY → LX |     |     |                  |                  |             |                     |
| P 4           | LX → MY |     |     |                  |                  |             |                     |
| P 5           | MX → LY |     |     |                  |                  |             |                     |
| Q 5           | LX → MY |     |     |                  |                  |             |                     |
| Q 4           | MX → LY |     |     |                  |                  |             |                     |
| Q 3           | LY → MX |     |     |                  |                  |             |                     |
| Q 2           | MY → LX |     |     |                  |                  |             |                     |
| Q 1           | LX → MY |     |     |                  |                  |             |                     |

## Independent reproduction and popup cost

After timing, exchange only the pair 4 instructions and sanitized L
report. Hide the result until the other tester independently classifies
the scenario. Reproduce the input, evaluation instant and result in a
fresh profile without help from the author.

P → Q ____ · Q → P ____ · Evidence IDs ____

Separately repeat pair 2 with three copies in order, first Management,
then Reports, then Web. Time from first open to last paste. After every
paste return to the app and reopen to verify an empty session. For
copies two and three, time each rebuild from reopen to restoration of
both mappings. Calculate `100 × (rebuild 1 + rebuild 2) / total`.

| Tester | Total s | Rebuild 1 s | Rebuild 2 s | Share % | Mistakes / notes |
| ------ | ------- | ----------- | ----------- | ------- | ---------------- |
| P      |         |             |             |         |                  |
| Q      |         |             |             |         |                  |

Exclude this exercise from the five paired reductions. A median share
of at least 25% or any rebuild error warrants a separate side panel
study. Otherwise keep the popup. Preserve the current retention limits.

## Decision in priority order

1. **STOP** immediately on a leak, recovery of a secret from a closed
   session or confirmed copying of another service's sample by the
   extension. Disable the package, follow the [removal steps](../README.md#end-a-session-or-remove-the-build)
   and return to the manual workflow.
2. **NOT RUN** if a participant, required evidence, measurement or
   reproduction is missing.
3. **GO** requires 5/5 correct L answers from each person, a median
   reduction of at least 25% across all ten pairs, both reproductions
   successful and zero leaks.
4. **ITERATE** for other complete results. Identify the cause, correct
   it and rerun the pilot.

- P M/L ____ · Q M/L ____ · Median reductions P/Q/all ____
- Leak count ____ · Evidence IDs ____ · Popup recommendation ____

**Current decision — NOT RUN.** Next step is to verify the entry
checks and schedule both testers. Record the decision and evidence in
the QA-37 execution record. Distribution requires a separate decision.
