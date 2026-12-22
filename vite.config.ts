import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: {
    target: "chrome106",
    assetsInlineLimit: 0,
    modulePreload: false,
    rolldownOptions: { input: "popup.html" },
  },
});
