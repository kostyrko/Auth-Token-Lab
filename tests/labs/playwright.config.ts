import { defineConfig } from "@playwright/test";

// Opt-in. A build without the experimental views must fail these checks.
export default defineConfig({
  testMatch: "packaged.spec.ts",
  reporter: "list",
  use: { trace: "off", screenshot: "off", video: "off" },
});
