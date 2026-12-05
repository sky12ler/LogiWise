import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@logiwise/prisma", "@aws-sdk/client-bedrock-runtime"],
  experimental: { serverActions: { bodySizeLimit: "8mb" } },
};

export default nextConfig;
