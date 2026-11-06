import type { NextConfig } from "next";
import path from "path";

const repoRoot = path.resolve(__dirname, "../..");

const nextConfig: NextConfig = {
  // Docker image only — Vercel uses its own Next.js output
  ...(process.env.DOCKER === "1" ? { output: "standalone" as const } : {}),
  serverExternalPackages: ["pg", "bcryptjs", "wreq-js"],
  // Include vocab CSV in serverless traces (admin seed on Vercel).
  outputFileTracingRoot: repoRoot,
  outputFileTracingIncludes: {
    "/api/admin/seed-words": ["./data/words/cefr-lemmas.csv"],
  },
  experimental: {
    serverActions: { bodySizeLimit: "512mb" },
  },
  env: {
    PROJECT_ROOT: repoRoot,
  },
};

export default nextConfig;
