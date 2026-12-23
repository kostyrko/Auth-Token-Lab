import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => {
  const pages = mode === "pages";
  return {
    root: pages ? "site" : ".",
    publicDir: resolve(import.meta.dirname, "public"),
    base: "./",
    build: {
      // Pages shares the icons but must never copy the extension manifest or worker.
      copyPublicDir: !pages,
      target: "chrome109",
      assetsInlineLimit: 0,
      modulePreload: false,
      rolldownOptions: {
        input: resolve(import.meta.dirname, pages ? "site/demo.html" : "popup.html"),
      },
    },
  };
});
