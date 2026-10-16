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
      // The public Help Center lives at /docs (the old "Legal Center" name
      // is retired — owner ruling 2026-10-13). The legacy URL keeps working.
      { source: "/legal-center", destination: "/docs", permanent: true },
      // Contact Us and Accessibility are cataloged INSIDE the Help Center
      // (Help domain → Public Website Help → Contact / Accessibility
      // articles) — the standalone pages are retired, never 404'd.
      { source: "/contact", destination: "/docs/help/contact/contact-us", permanent: true },
      { source: "/accessibility", destination: "/docs/help/accessibility/website-accessibility", permanent: true },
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
      // Retired sign-in scheme — the doors live under /access-* now. The
      // old single /login path (still in email footers, bookmarks, and the
      // SEO page spec) 404'd, as did its siblings.
      { source: "/login", destination: "/access-customer", permanent: true },
      { source: "/signin", destination: "/access-customer", permanent: true },
      // (No bare "/sign-in" redirect: the learn subdomain's door lives at
      // learn.aapawz.com/sign-in and the proxy rewrites it to
      // /learn/sign-in — config redirects run first and would break it.)
      { source: "/signup", destination: "/access-customer", permanent: true },
      { source: "/register", destination: "/access-customer", permanent: true },
      { source: "/my-account", destination: "/account", permanent: true },
      // Retired /portal/* scheme — no pages exist under it anymore (the
      // proxy's role guard could only bounce or 404). Send each legacy
      // portal root to its modern home.
      { source: "/portal/admin", destination: "/admin", permanent: true },
      { source: "/portal/admin/:path*", destination: "/admin/:path*", permanent: true },
      { source: "/portal/employee", destination: "/employee", permanent: true },
      { source: "/portal/employee/:path*", destination: "/employee/:path*", permanent: true },
      { source: "/portal/groomer", destination: "/employee", permanent: true },
      { source: "/portal/groomer/:path*", destination: "/employee/:path*", permanent: true },
      { source: "/portal/shop", destination: "/shop", permanent: true },
      { source: "/portal/grooming", destination: "/book", permanent: true },
      { source: "/portal/learner", destination: "/learn", permanent: true },
      { source: "/portal/unauthorized", destination: "/access-customer", permanent: true },
      // Common typed / bookmarked storefront paths that 404'd — the bare
      // /products (PDPs live at /products/:slug) and singular /product/:slug
      // (the pre-2026 URL pattern), bag/cart aliases, and bare section
      // roots whose folders only carry [slug] children.
      { source: "/products", destination: "/shop", permanent: true },
      { source: "/product/:slug", destination: "/products/:slug", permanent: true },
      { source: "/bag", destination: "/shop/bag", permanent: true },
      { source: "/cart", destination: "/shop/bag", permanent: true },
      { source: "/checkout", destination: "/shop/checkout", permanent: true },
      { source: "/booking", destination: "/book", permanent: true },
      { source: "/grooming", destination: "/services", permanent: true },
      // The training department's live hub slug is training-behavior
      // (taxonomy_nodes, both animals); the short /training slug has no
      // node and rendered the not-found page. Typed/bookmarked URLs land
      // on the real hub instead.
      { source: "/shop/dog/training", destination: "/shop/dog/training-behavior", permanent: true },
      { source: "/shop/cat/training", destination: "/shop/cat/training-behavior", permanent: true },
      // Empty collection child shells (link/404 census 2026-10-15 §D):
      // these child paths have no collection of their own — each lands on
      // its parent collection's real landing. The paths are also excluded
      // from the sitemap (KNOWN_REDIRECT_PATHS in sitemap-source.ts).
      { source: "/shop/collections/new-pet-essentials", destination: "/shop/collections/new/new-pet-essentials", permanent: true },
      { source: "/shop/collections/low-prices-everyday-essentials/cat-food", destination: "/shop/collections/low-prices-everyday-essentials", permanent: true },
      { source: "/shop/collections/low-prices-everyday-essentials/cat-supplies-under-20", destination: "/shop/collections/low-prices-everyday-essentials", permanent: true },
      { source: "/shop/collections/low-prices-everyday-essentials/dog-cat-food-bags-under-19-99", destination: "/shop/collections/low-prices-everyday-essentials", permanent: true },
      { source: "/shop/collections/low-prices-everyday-essentials/dog-cat-food-toppers-under-10", destination: "/shop/collections/low-prices-everyday-essentials", permanent: true },
      { source: "/shop/collections/low-prices-everyday-essentials/dog-cat-toys-under-5", destination: "/shop/collections/low-prices-everyday-essentials", permanent: true },
      { source: "/shop/collections/low-prices-everyday-essentials/flea-tick-solutions", destination: "/shop/collections/low-prices-everyday-essentials", permanent: true },
      { source: "/shop/collections/pride-for-pets/dog-pride", destination: "/shop/collections/pride-for-pets", permanent: true },
      { source: "/shop/collections/spring/spring-cleaning", destination: "/shop/collections/spring", permanent: true },
      { source: "/shop/collections/spring/spring-fashion", destination: "/shop/collections/spring", permanent: true },
      { source: "/shop/collections/spring/spring-travel", destination: "/shop/collections/spring", permanent: true },
      { source: "/shop/collections/fourth-of-july/calming-supplements", destination: "/shop/collections/fourth-of-july", permanent: true },
      { source: "/shop/collections/fourth-of-july/clothes-accessories", destination: "/shop/collections/fourth-of-july", permanent: true },
      { source: "/shop/collections/fourth-of-july/collars-leashes-harnesses", destination: "/shop/collections/fourth-of-july", permanent: true },
      { source: "/shop/collections/fourth-of-july/food-treats", destination: "/shop/collections/fourth-of-july", permanent: true },
      { source: "/shop/collections/fourth-of-july/toys", destination: "/shop/collections/fourth-of-july", permanent: true },
      { source: "/shop/collections/st-patricks-day/st-patricks-day-cat", destination: "/shop/collections/st-patricks-day", permanent: true },
      { source: "/shop/collections/st-patricks-day/st-patricks-day-my-human", destination: "/shop/collections/st-patricks-day", permanent: true },
      { source: "/shop/collections/summer-adventures/hydrating-food-treats", destination: "/shop/collections/summer-adventures", permanent: true },
      { source: "/shop/collections/summer-adventures/summer-clothing-accessories", destination: "/shop/collections/summer-adventures", permanent: true },
      { source: "/shop/collections/summer-adventures/summer-toys", destination: "/shop/collections/summer-adventures", permanent: true },
      { source: "/shop/collections/valentines-day/my-human-valentines-day", destination: "/shop/collections/valentines-day", permanent: true },
      { source: "/shop/collections/winter/winter-toys-treats", destination: "/shop/collections/winter", permanent: true },
      { source: "/shop/collections/winter/winter-weather-essentials", destination: "/shop/collections/winter", permanent: true },
      // (No "/policies" redirect: policies live on their OWN index at
      // /policies — they are not cataloged in the Help Center.)
      // Pawzsly U unification — the article library lives in ONE place:
      // /pawzsly-u (catalog) + /pawzsly-u/<slug|category path> (articles).
      // The old /pawzsly-u/memphis/* canonicals and every /guides/* URL
      // 308 to the same article in the unified library. The five two-segment
      // /guides/<section>/<slug> rules must precede the generic :path* rule
      // (their slugs are bare guide slugs, not category paths).
      { source: "/pawzsly-u/memphis", destination: "/pawzsly-u", permanent: true },
      { source: "/pawzsly-u/memphis/:path*", destination: "/pawzsly-u/:path*", permanent: true },
      { source: "/dog-breeds", destination: "/pawzsly-u", permanent: true },
      { source: "/guides", destination: "/pawzsly-u", permanent: true },
      { source: "/guides/grooming/:slug", destination: "/pawzsly-u/:slug", permanent: true },
      { source: "/guides/nutrition/:slug", destination: "/pawzsly-u/:slug", permanent: true },
      { source: "/guides/health/:slug", destination: "/pawzsly-u/:slug", permanent: true },
      { source: "/guides/buying-guides/:slug", destination: "/pawzsly-u/:slug", permanent: true },
      { source: "/guides/local/:slug", destination: "/pawzsly-u/:slug", permanent: true },
      { source: "/guides/:path*", destination: "/pawzsly-u/:path*", permanent: true },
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
