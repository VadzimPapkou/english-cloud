import type { UserConfig } from "vite";

export const baseConfig = (mode: string): UserConfig => ({
  root: "src",
  build: {
    target: ["es2020", "edge88", "firefox78", "chrome87", "safari14"],
    minify: mode !== "development",
    outDir: "../dist",
    emptyOutDir: false,
  },
  esbuild: { legalComments: "inline" },
  define: {
    __DEV__: JSON.stringify(mode === "development"),
  },
});
