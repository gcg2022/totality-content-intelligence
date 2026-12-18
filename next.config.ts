import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // LinkedIn analytics exports and image uploads come through server actions
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
  serverExternalPackages: ["exceljs", "@resvg/resvg-js"],
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
