import type { NextConfig } from "next";

const apiProxyOrigin = (
  process.env.DSK_API_PROXY_ORIGIN ?? "http://127.0.0.1:4000"
).replace(/\/$/, "");
const parsedApiProxyOrigin = new URL(apiProxyOrigin);
if (
  !["http:", "https:"].includes(parsedApiProxyOrigin.protocol) ||
  parsedApiProxyOrigin.username ||
  parsedApiProxyOrigin.password ||
  parsedApiProxyOrigin.pathname !== "/" ||
  parsedApiProxyOrigin.search ||
  parsedApiProxyOrigin.hash
) {
  throw new Error("DSK_API_PROXY_ORIGIN must be an HTTP(S) origin without credentials or a path");
}

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  allowedDevOrigins: ["*.e2b.app"],
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${parsedApiProxyOrigin.origin}/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
