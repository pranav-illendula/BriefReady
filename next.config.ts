import type { NextConfig } from "next";
import { getBaseSecurityHeaders } from "./lib/security/headers";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: getBaseSecurityHeaders(),
      },
    ];
  },
};

export default nextConfig;
