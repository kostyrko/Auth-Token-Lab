import { auditPrivacy } from "./privacy.ts";

// Run after the production build and again after the browser tests.
try {
  const config = (await import("../playwright.config.ts")).default;
  const folder = process.argv.includes("--labs") ? "dist-labs" : "dist";
  const result = auditPrivacy(process.cwd(), config, [], folder);
  if (result.ok) {
    console.log(
      `QA-35 static PASS · production dependencies 0 · direct dev tools ${result.devTools} · marker hits 0`,
    );
  } else {
    process.exitCode = 1;
    console.error("QA-35 static FAIL");
    for (const [channel, hits] of Object.entries(result.findings)) console.error(channel, hits);
  }
} catch {
  process.exitCode = 1;
  console.error("QA-35 static FAIL · configuration 1");
}
