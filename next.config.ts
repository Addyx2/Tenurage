import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // Spreadsheet imports: Next allows 1 MB unless told otherwise, and Vercel stops at 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      // The link in this address signs someone in: never pass it on.
      { source: "/reset", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
};

export default config;
