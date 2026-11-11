import { defineConfig, mergeConfig } from "vite";
import { baseConfig } from "./vite.base.config.ts";

export default defineConfig(({ mode }) =>
  mergeConfig(baseConfig(mode), {
    build: {
      rollupOptions: {
        input: "./src/background.ts",
        output: {
          inlineDynamicImports: true,
          entryFileNames: "background.bundle.js",
        },
      },
    },
  }),
);
