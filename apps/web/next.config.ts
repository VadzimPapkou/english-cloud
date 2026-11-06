import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  // Docker image only — Vercel uses its own Next.js output
  ...(process.env.DOCKER === "1" ? { output: "standalone" as const } : {}),
  serverExternalPackages: ["pg", "bcryptjs", "wreq-js"],
  experimental: {
    serverActions: { bodySizeLimit: "512mb" },
  },
  env: {
    PROJECT_ROOT: path.resolve(__dirname, "../.."),
  },
};

export default nextConfig;
