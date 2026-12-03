import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@logiwise/prisma"],
  experimental: { serverActions: { bodySizeLimit: "8mb" } },
};

export default nextConfig;
