import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@logiwise/prisma", "@aws-sdk/client-bedrock-runtime"],
  experimental: { serverActions: { bodySizeLimit: "8mb" } },
  // Dev only: let the app load when opened at 127.0.0.1 as well as localhost.
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
