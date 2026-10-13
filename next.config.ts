import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // The sandbox preview gateway forwards requests with the browser's real
  // origin (https://preview-chat-*.space-z.ai) while rewriting Host to
  // localhost:3000 — Next dev flags those /_next requests as cross-origin.
  // Allow the preview origin pattern so HMR/styles always load clean there.
  allowedDevOrigins: ["https://*.space-z.ai"],
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  async redirects() {
    return [
      // Document Center moved: the legal tree's section-2 pages need the
      // clean /legal-center name, so the Center lives at /docs.
      { source: "/legal-center", destination: "/docs", permanent: true },
      // Groomer Portal renamed to Employee Portal (one landing place for
      // every employee, groomers included) — old URLs keep working.
      { source: "/groomer", destination: "/employee", permanent: true },
      { source: "/groomer/:path*", destination: "/employee/:path*", permanent: true },
      // Employee door flattened: /employee is the single entry (it renders
      // the sign-in door for signed-out visitors) — the /access-* scheme is
      // retired for employees.
      { source: "/access-groomer", destination: "/employee", permanent: true },
      // Obsolete Learn door duplicates — /learn/sign-in is the only door.
      { source: "/learn/login", destination: "/learn/sign-in", permanent: true },
      { source: "/learn/signin", destination: "/learn/sign-in", permanent: true },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "i.pravatar.cc" },
      { protocol: "https", hostname: "aapawz.com" },
      { protocol: "https", hostname: "qdgfkxbkqcnuhckhvhzd.supabase.co" },
    ],
  },
};

export default nextConfig;
