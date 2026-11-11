import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, mergeConfig, type Plugin } from "vite";
import { baseConfig } from "./vite.base.config.ts";

const copyStyles: Plugin = {
  name: "copy-content-styles",
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: "styles.css",
      source: readFileSync(resolve(__dirname, "src/styles.css"), "utf8"),
    });
  },
};

export default defineConfig(({ mode }) =>
  mergeConfig(baseConfig(mode), {
    build: {
      rollupOptions: {
        input: "./src/content.ts",
        output: {
          inlineDynamicImports: true,
          entryFileNames: "content.bundle.js",
        },
      },
    },
    plugins: [copyStyles],
  }),
);
