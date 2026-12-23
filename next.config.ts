import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // Reports: pdfkit reads its own files, and ours are the fonts.
  serverExternalPackages: ["pdfkit"],
  outputFileTracingIncludes: { "/api/swarmp/chat": ["./lib/reports/fonts/*.ttf"], "/api/assets/schedule": ["./lib/reports/fonts/*.ttf"] },
  // Spreadsheet imports: Next allows 1 MB unless told otherwise, and Vercel stops at 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // Viewings are in the Calendar now. Swarmp used to be called Bot, and Swarmp Push was Linkbot. Docs was listed twice. Old links and bookmarks still work.
  async redirects() {
    return [
      { source: "/viewings", destination: "/calendar?show=viewing", permanent: false },
      { source: "/cornerstone/docs", destination: "/docs", permanent: false },
      { source: "/bot", destination: "/swarmp", permanent: false },
      { source: "/linkbot/:path*", destination: "/push/:path*", permanent: false },
    ];
  },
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
