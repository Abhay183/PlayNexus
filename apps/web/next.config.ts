import type { NextConfig } from "next";

// Server-side address of the NestJS API. The browser never talks to it directly
// for REST: /api/* is proxied so the session cookie stays first-party.
// Trailing slashes are stripped: "https://api.example.com/" would otherwise produce "//api/..." paths, which some hosts
// answer with a redirect back to /api/... on this site – an endless redirect loop.
const API_INTERNAL_URL = (process.env.API_INTERNAL_URL?.trim() || "http://localhost:4000").replace(/\/+$/, "");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // Using the previous caching model (fetch-level caching) – simpler for this app.
  cacheComponents: false,
  poweredByHeader: false,
  output: "standalone",
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_INTERNAL_URL}/api/:path*` }];
  },
  async redirects() {
    // The IPL history section was removed; send old links and bookmarks to the league.
    return [
      { source: "/cricket-history", destination: "/league", permanent: true },
      { source: "/cricket-history/:path*", destination: "/league", permanent: true },
      { source: "/admin/history", destination: "/admin/league", permanent: true },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Static game artwork in public/games/<module>/… only. Must NOT match the /games and /games/<slug> pages:
      // a 1-day `public` browser/proxy cache on HTML would serve stale (and, before ISR, per-user) pages.
      { source: "/games/:module/:file+", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
    ];
  },
};

export default nextConfig;
