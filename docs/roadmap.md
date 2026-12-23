# Roadmap · Which token belongs to this API?

A tester can open Reports but gets an error when downloading a file. They want to identify the service, check the permissions on its most recent token and explain what the app did. The evidence matters. A request count, a test sample and a response from the app answer different questions.

## Available in 0.4.0

- **Which services did the app call?** [Separate window](../README.md#keep-the-api-list-open-while-you-test) checks the original tab again. Switching tabs leaves the target alone. Each window has its own test samples and history.
- **Which test token did I save for Reports?** [Test this tab](../README.md#copy-a-sample-for-one-api) shows the selected API, source, time supplied, expiry and both copy formats. **JWT claims** shows selected fields without revealing the raw sample. Replacing Reports leaves Web alone.
- **What happens when the app loses a setting or session entry?** [Storage](../README.md#test-a-missing-entry) previews and removes one named local or session storage entry on the QA site after confirmation. The tester records the observed behavior. A sign-in redirect disconnects the page but leaves the outcome choices available in that view.
- **What should I expect?** Simulator, History and Export distinguish what happened in an exercise from whether it matched the expectation. Labs can compare two snapshots and prepare a test plan.

**Open requirement.** A tester still cannot copy the latest token the app actually sent to Reports without supplying a sample. The current build does not inspect authentication headers. Request counts and manual assignments cannot establish which credential was used. A newer sign-in on the site does not update the extension's copy.

## Reference comparison

The [Token Manager Pro listing](https://chromewebstore.google.com/detail/token-manager-pro/ilcgdekeincbeeaekgbkhlaceaelbmef) describes the product's advertised features. The supplied screenshots show a different product, **Bearer Token Grabber**. We reviewed the listing and the visible controls without running either product.

| Reference feature                        | Auth Token Lab 0.4.0                                                                      | Next question for QA                                                                                         |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Automatic Bearer detection               | API counts and samples supplied by the tester                                             | What trusted evidence can a controlled QA environment provide about which test identity or version was used? |
| Decoded JWT, countdown and alerts        | Selected fields, UTC dates and expiry warnings while the window is open                   | Can a junior tester explain that the issuer's claims alone cannot prove access?                              |
| Ten recent tokens                        | History records local actions without credentials                                         | Would a change history of labels and times explain rotation without saving past values?                      |
| Cookie and storage editing               | One confirmed, named storage removal on a QA page. Cookies and Labs Inject use Demo only. | Which additional changes have a reliable scope, recovery procedure and observable outcome?                   |
| Automatic copy                           | Explicit copy actions, including a single Bearer prefix when requested                    | Can a keyboard action speed up copying a selected test sample without surprising the tester?                 |
| Local operation and themes               | Local processing and System, Light and Dark themes                                        | Is the source, selected API and expiry readable in every theme?                                              |
| Screenshot controls for cURL and renewal | No equivalent. **Refresh APIs** only rescans the original page.                           | Can a redacted request example and instructions for the team's approved sign-in flow help?                   |

## Release checks and remaining work

| Work                                   | What to check                                                                                                                                                                        | Status                                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| ATL-034–037 · Source and API selection | Give Web and Reports different synthetic samples, update Reports, rescan, switch tabs and copy each format. Verify the source is clear. Use independent evidence for actual API use. | Manual workflow implemented. Automatic identification remains open.                               |
| ATL-038–039 · History and shortcuts    | Check whether a tester can explain which sample changed. Keep clipboard actions deliberate.                                                                                          | Under review                                                                                      |
| ATL-040–041 · App behavior             | Confirm cancellation, stale previews, redirects, correct storage scope and the difference between deleting an entry and observing a sign-out.                                        | Single-entry removal implemented. Cookie editing, replacement and automatic recovery remain open. |
| ATL-042 · First-use pilot              | Two independent testers, including someone new to QA, choose the correct service, explain expiry and distinguish setup from app behavior without coaching.                           | Pilot pending                                                                                     |

Use synthetic accounts and loopback fixtures for regression tests. Exclude token values, claims, site identifiers and storage names from shared reports. See the [privacy checks](qa/ATL-023.md) and [storage decision](decisions/ATL-029.md).
