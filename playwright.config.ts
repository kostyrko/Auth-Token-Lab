import { defineConfig } from "@playwright/test";

export default defineConfig({
  reporter: "list",
  projects: [
    { name: "ui", testDir: "./tests/ui" },
    { name: "fixtures", testDir: "./tests/fixtures" },
    { name: "extension", testDir: "./tests/extension" },
  ],
  use: {
    trace: "off",
    screenshot: "off",
    video: "off",
  },
});
