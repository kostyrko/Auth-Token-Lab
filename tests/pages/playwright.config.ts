import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4189/Auth-Token-Lab/";
export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  reporter: "list",
  use: { baseURL, trace: "off", screenshot: "off", video: "off" },
  webServer: {
    cwd: process.cwd(),
    command: "npm run preview:pages -- --port 4189 --strictPort",
    url: baseURL,
    reuseExistingServer: false,
  },
});
