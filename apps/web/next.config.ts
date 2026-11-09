import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import path from "path";

const repoRoot = path.resolve(__dirname, "../..");
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Docker image only — Vercel uses its own Next.js output
  ...(process.env.DOCKER === "1" ? { output: "standalone" as const } : {}),
  serverExternalPackages: ["pg", "bcryptjs", "wreq-js"],
  // Include vocab CSV + SQL migrations in serverless traces.
  // scripts/sql is needed app-wide: getUser auto-heals missing columns via migrate.
  outputFileTracingRoot: repoRoot,
  outputFileTracingIncludes: {
    "/*": ["./scripts/sql/**/*"],
    "/api/*": ["./scripts/sql/**/*"],
    "/api/admin/seed-words": [
      "./data/words/cefr-lemmas.csv",
      "./scripts/sql/**/*",
    ],
    "/api/admin/migrate": ["./scripts/sql/**/*"],
  },
  experimental: {
    serverActions: { bodySizeLimit: "512mb" },
  },
  env: {
    PROJECT_ROOT: repoRoot,
  },
};

export default withNextIntl(nextConfig);
