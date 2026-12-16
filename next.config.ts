import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A self-contained server in .next/standalone, used for the AWS Lambda package. `next start` still works.
  output: "standalone",
  // The generated Prisma client and its query engines are loaded at runtime, so tracing can't find them.
  outputFileTracingIncludes: { "/**": ["./node_modules/@logiwise/prisma/**"] },
  serverExternalPackages: ["@logiwise/prisma", "@aws-sdk/client-bedrock-runtime"],
  experimental: { serverActions: { bodySizeLimit: "8mb" } },
  // Dev only: let the app load when opened at 127.0.0.1 as well as localhost.
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
