# Auth Token Lab

Auth Token Lab 0.1.0 is a local Chrome Manifest V3 extension. The first build
(ATL-001) displays the project name, the package version and **No test sessions**.
It follows the system light or dark theme.

The extension requests no permissions or host access. It has no background
worker, content scripts, storage, analytics or remote dependencies. Its
[content security policy](public/manifest.json) limits scripts, styles and images
to the package and blocks network connections. This build does not inspect tabs,
handle tokens or cookies, inject code or simulate sessions.

## Build from a clean checkout

Use Node.js 26.14.0 (see `.nvmrc`) and npm 11.21.3. Run these commands from the
repository root. The initial download of dependencies and Playwright's Chromium
requires internet access unless both are already cached.

```sh
npm ci
npx playwright install chromium
npm run check
npm run build
```

`npm run check` runs strict TypeScript checks and Biome. Vite builds `dist/`
with relative asset paths. The build compares the packaged manifest with the
source manifest and verifies that the referenced popup and icons are local,
nonempty files. The browser only needs `dist/`. No development server is needed.

## Run the tests

After installing Chromium, `npm test` runs the checks, builds the extension
and runs all four test suites. Build first for individual package, popup and
extension checks. The local fixture suite runs independently of `dist/`.

| Command                              | Coverage                                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run test:unit`                  | Vitest checks the manifest, permission set and CSP. A copy with a missing popup must fail validation. The original package must still pass. |
| `npm run test:ui`                    | Playwright renders the built HTML from a temporary loopback server at 440 and 320 px in light and dark modes.                               |
| `npm run test:fixtures`              | Compares local applications A and B against a handwritten map and checks pilot, navigation, redirect and buffer cases.                      |
| `npm run test:extension`             | Playwright loads the unpacked build in a new temporary Chromium profile in headless mode.                                                   |
| `npm run test:extension -- --headed` | Runs the same extension test with a visible browser window.                                                                                 |

The [extension test](tests/extension/popup.spec.ts) gets the installed ID from
`chrome://extensions/` and switches the browser context offline. It opens the
manifest's popup URL in a tab and checks the rendered view, errors and resource
requests. It then calls `chrome.action.openPopup()` from that tab and checks
the actual popup width and empty state. This catches layout errors that a
fixed-size tab can hide. The test uses the same manifest as the unpacked build,
without extra permissions or a service worker. It closes the profile afterwards.

The toolbar click and dismissal behavior have a separate manual check below.
See [Playwright's extension guide](https://playwright.dev/docs/chrome-extensions)
for the browser and persistent profile setup.

## Run the local QA applications

Run `npm run fixtures` from the repository root after `npm ci`. Open the
printed **Fixture A** or **Fixture B** link in a clean browser profile.
Each run binds local ports on `127.0.0.1`. Stop the servers with Ctrl+C.

- **A** runs five steps in sequence. When **Ready after A5** appears, click
  **Schedule A6 in 15s** before opening the popup. The page makes one more
  request while the popup stays open.
- **B** runs ten steps across two ports. Nine resource entries belong to
  the main document and one belongs to an iframe.

These pages generate synthetic traffic for later detection tests. The
extension still displays **No test sessions**. The servers and expected
results are excluded from the extension. See the [fixture map and QA evidence](docs/qa/ATL-002.md)
for expected groups, timing signals and additional scenarios.

## Load and check the extension in Chrome

1. Open a dedicated Chrome test profile. Keep it separate from personal or work profiles.
2. Visit `chrome://extensions/` and enable **Developer mode** in that profile.
3. Click **Load unpacked** and select the generated `dist/` directory containing
   `manifest.json`. Confirm that **Auth Token Lab** is enabled at version **0.1.0**.
4. Open **Details**. Verify there are no special permissions or additional site
   access. Turn on **Pin to toolbar**.
5. With the test browser offline and no development server running, open a blank
   tab and click the flask icon. Verify **Auth Token Lab**, **v0.1.0** and
   **No test sessions**. The header should fit on one line at the default zoom.
6. Click the page outside the popup. It should close. Click the icon again and
   verify that the empty state is unchanged.
7. Check the extension card for errors. Record the browser version and the
   actual toolbar result separately from the automated test results.

After editing the source, run `npm run build` and click **Reload** on the
extension card. Reopen the popup to see the new build.

To remove the test build, go to `chrome://extensions/` in that same profile,
find **Auth Token Lab**, click **Remove** and confirm. Verify the card and
toolbar icon disappear. Turn off Developer mode if you enabled it only for this check.

## Icons

The four PNGs in `public/icons/` are included in the repository. To regenerate
them after changing [the SVG source](artwork/lab.svg), use `rsvg-convert` from
librsvg. The regular build does not require this tool.

```sh
for size in 16 32 48 128; do
  rsvg-convert --width "$size" --height "$size" artwork/lab.svg --output "public/icons/lab-$size.png"
done
```
