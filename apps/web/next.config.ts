import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pg", "bcryptjs", "wreq-js"],
  experimental: {
    serverActions: { bodySizeLimit: "512mb" },
  },
  env: {
    PROJECT_ROOT: path.resolve(__dirname, "../.."),
  },
};

export default nextConfig;
