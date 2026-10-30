import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  output: "standalone",
  // The 300s timeout that stood here was a crutch: builds were dying in
  // static generation because DB-reading pages were being pre-rendered
  // against the same small database pool the live site uses, and let-
  // ting each dying prerender hold a worker for five minutes made the
  // pile-up worse. The fix is architectural (2026-10-22): NO database-
  // backed page family pre-renders at build anymore (product pages and
  // shop category pages both generate zero static params and render on
  // demand under ISR), so what remains in static generation is shells
  // and static data that finish in seconds. Back to the 60s default,
  // where a slow static page fails loudly instead of strangling a
  // deploy, and static generation is capped at 4 concurrent pages so
  // the remaining set can never fan out 29-wide again.
  staticPageGenerationTimeout: 60,
  // The Pawzsly knowledge corpus (src/content/corpus/, generated from the
  // published Supabase content stores) is read from disk at runtime by the
  // knowledge search API and the Pawzsly chat grounding — trace it into
  // those two server functions so the standalone output carries it.
  outputFileTracingIncludes: {
    "/api/knowledge/search": ["./src/content/corpus/**"],
    "/api/pawzly/chat": ["./src/content/corpus/**"],
  },
  experimental: {
    staticGenerationMaxConcurrency: 4,
    // 4GB box, no swap: the kernel OOM-killer has been shooting the dev
    // server mid-session (hard crash, every route 404s until the keeper
    // respawns). With this limit the dev server GRACEFULLY restarts at
    // the limit with its compile cache saved instead — brief reload, no
    // dead window, no stale-chunk 404s in open tabs.
    // 2026-10-23: lowered 2800MB -> 1000MB. The 2800MB value was tuned for
    // the local dev box, but it also governs Vercel production builds:
    // three consecutive ship-branch builds were kernel-killed (exit 137)
    // during compile because Turbopack grew toward 2.8GB alongside npm +
    // Node on the standard build machine. At 1000MB Turbopack self-limits
    // (spills / restarts its workers) instead of being SIGKILLed. The dev
    // server's graceful-restart threshold lowers with it — accepted trade:
    // production builds must not die. (Bytes: 1000 * 1024 * 1024.)
    // 2026-10-25: DEV builds of this monolith run on a 4GB/no-swap sandbox
    // where a COLD compile of "/" peaks past the kernel's ceiling and dies
    // silently. Confirmed by kernel log: "Out of memory: Killed process
    // (next-server) anon-rss: 2414364kB" — three concurrent route compiles
    // spiked total RSS to 2.4GB. Dev-only squeeze: 450MB engine budget +
    // the dev filesystem cache, so a completed compile persists across
    // restarts instead of being recomputed (and re-dying) from zero each
    // boot. PRODUCTION (Vercel) keeps the proven 1000MB — this branch only
    // changes NODE_ENV=development.
    turbopackMemoryLimit:
      process.env.NODE_ENV === "development" ? 471859200 : 1048576000,
    // Persist Turbopack's dev compile cache to .next — a cold boot then
    // replays the previous session's compile instead of re-deriving the
    // full ~25k-module graph of the landing page inside one process.
    // Dev-only knob; if this Next version ignores it, it is a no-op.
    turbopackFileSystemCacheForDev: true,
  },
  // The sandbox preview gateway forwards requests with the browser's real
  // origin (https://preview-chat-*.space-z.ai) while rewriting Host to
  // localhost:3000 — Next dev flags those /_next requests as cross-origin.
  // NOTE (Next 16.1.3): the dev-origin check compares the BARE hostname
  // against each entry, so protocol-prefixed patterns never match — and
  // merely defining allowedDevOrigins switches the check from warn to
  // BLOCK. The protocol-less wildcard is the form that actually matches.
  allowedDevOrigins: ["*.space-z.ai", "space-z.ai", "https://*.space-z.ai"],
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
      { source: "/signup", destination: "/create-account", permanent: true },
      { source: "/register", destination: "/create-account", permanent: true },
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
      { source: "/portal/grooming", destination: "/book/appointment", permanent: true },
      // The legacy /book detour page is retired (owner ruling 2026-10-30,
      // CTA click-audit): booking lives at /book/appointment, services are
      // browsed at /services. Old /book links land in the real flow.
      { source: "/book", destination: "/book/appointment", permanent: true },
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
      // /checkout IS the custom on-site checkout page (src/app/checkout) —
      // a stale permanent redirect once sent it to /shop/checkout, a route
      // that does not exist, 404ing every bag checkout (found live
      // 2026-10-21 evening). The inverse heal below rescues the dead URL.
      // Owner routing doctrine 2026-10-22: a route that truly moved
      // forwards PERMANENTLY (308) — never a 307. /checkout is this
      // address's canonical home (the heal above stands; only its
      // status class changes).
      { source: "/shop/checkout", destination: "/checkout", permanent: true },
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
      // (No "/policies" redirect needed here: the /policies route stubs
      // 308 every legacy policy URL to its Help Center article —
      // owner ruling 2026-10-20: Legal lives in the Help Center at
      // /docs/legal, the standalone /policies pages are retired.)
      // Pet Education restructure (owner directive 2026-10-21): the two
      // sides are separated. Pawzsly U is course learning/teaching and
      // lives at Learn — /pawzsly-u routes there. The article library
      // (Pet Education) has its own home at /pet-education; nothing
      // renders from the seopages copy. Every legacy library URL —
      // /pawzsly-u/* articles, the old memphis canonicals, /guides/*,
      // /dog-breeds — 308s to the same article at /pet-education.
      { source: "/pawzsly-u/memphis", destination: "/pet-education", permanent: true },
      { source: "/pawzsly-u/memphis/:path*", destination: "/pet-education/:path*", permanent: true },
      { source: "/pawzsly-u", destination: "/learn", permanent: true },
      { source: "/pawzsly-u/:path*", destination: "/pet-education/:path*", permanent: true },
      { source: "/dog-breeds", destination: "/pet-education", permanent: true },
      { source: "/guides", destination: "/pet-education", permanent: true },
      { source: "/guides/grooming/:slug", destination: "/pet-education/:slug", permanent: true },
      { source: "/guides/nutrition/:slug", destination: "/pet-education/:slug", permanent: true },
      { source: "/guides/health/:slug", destination: "/pet-education/:slug", permanent: true },
      { source: "/guides/buying-guides/:slug", destination: "/pet-education/:slug", permanent: true },
      { source: "/guides/local/:slug", destination: "/pet-education/:slug", permanent: true },
      { source: "/guides/:path*", destination: "/pet-education/:path*", permanent: true },
      // Pre-rename shop taxonomy branches (link/404 census 2026-10-15 §C):
      // these slugs have no taxonomy node and rendered the soft-404 page;
      // each lands on its verified live equivalent under the current slug.
      { source: "/shop/cat/flea-tick-solutions-for-cats", destination: "/shop/cat/flea-tick-solutions", permanent: true },
      { source: "/shop/dog/collars-harnesses-leashes", destination: "/shop/dog/collars-leashes-harnesses", permanent: true },
      { source: "/shop/dog/crates-containment", destination: "/shop/dog/crates-gates-housing-accessories", permanent: true },
      { source: "/shop/dog/flea-tick-solutions-for-dogs", destination: "/shop/dog/flea-tick-solutions", permanent: true },
      { source: "/shop/dog/flea-tick-solutions-for-dogs/dog-flea-tick-combs", destination: "/shop/dog/flea-tick-solutions/dog-flea-tick-combs", permanent: true },
      { source: "/shop/dog/flea-tick-solutions-for-dogs/flea-tick-prevention-collars-for-dogs", destination: "/shop/dog/flea-tick-solutions/flea-tick-prevention-collars-for-dogs", permanent: true },
      { source: "/shop/dog/flea-tick-solutions-for-dogs/flea-tick-shampoos-for-dogs", destination: "/shop/dog/flea-tick-solutions", permanent: true },
      { source: "/shop/dog/flea-tick-solutions-for-dogs/topical-flea-tick-treatment-for-dogs", destination: "/shop/dog/flea-tick-solutions/topical-flea-tick-treatment-for-dogs", permanent: true },
      { source: "/shop/dog/travel", destination: "/shop/dog/outdoor-travel-gear", permanent: true },
      { source: "/shop/dog/travel/backpack-carriers", destination: "/shop/dog/outdoor-travel-gear/travel-gear-carriers", permanent: true },
      { source: "/shop/dog/travel/bicycle-carriers", destination: "/shop/dog/outdoor-travel-gear/travel-gear-carriers", permanent: true },
      { source: "/shop/dog/travel/bicycle-trailers", destination: "/shop/dog/outdoor-travel-gear", permanent: true },
      { source: "/shop/dog/travel/car-travel-accessories", destination: "/shop/dog/outdoor-travel-gear/car-accessories", permanent: true },
      { source: "/shop/dog/travel/carriers", destination: "/shop/dog/outdoor-travel-gear/travel-gear-carriers", permanent: true },
      { source: "/shop/dog/travel/purses", destination: "/shop/dog/outdoor-travel-gear", permanent: true },
      { source: "/shop/dog/travel/slings", destination: "/shop/dog/outdoor-travel-gear", permanent: true },
      { source: "/shop/dog/travel/strollers", destination: "/shop/dog/outdoor-travel-gear", permanent: true },
      { source: "/shop/dog/treats", destination: "/shop/dog/treats-chews", permanent: true },
      { source: "/shop/dog/treats/biscuits", destination: "/shop/dog/treats-chews/dog-biscuits-cookies-snacks", permanent: true },
      { source: "/shop/dog/treats/cookies", destination: "/shop/dog/treats-chews/dog-biscuits-cookies-snacks", permanent: true },
      { source: "/shop/dog/treats/snacks", destination: "/shop/dog/treats-chews", permanent: true },
      { source: "/shop/dog/wellness", destination: "/shop/dog/health-wellness", permanent: true },
      { source: "/shop/dog/wellness/dental-care", destination: "/shop/dog/health-wellness/dog-dental-care", permanent: true },
      { source: "/shop/dog/wellness/digestive-remedies", destination: "/shop/dog/health-wellness", permanent: true },
      { source: "/shop/dog/wellness/dna-tests", destination: "/shop/dog/health-wellness", permanent: true },
      { source: "/shop/dog/wellness/hip-joint-care", destination: "/shop/dog/health-wellness", permanent: true },
      { source: "/shop/dog/wellness/itch-remedies", destination: "/shop/dog/health-wellness/dog-allergy-medicine-itch-relief", permanent: true },
      { source: "/shop/dog/wellness/supplements-vitamins", destination: "/shop/dog/health-wellness/dog-calming-aids-and-supplements", permanent: true },
      // (Removed 2026-10-18: /policies/terms-of-use no longer redirects to
      // terms-of-service. The document library program rebuilt §2.1.1 as
      // the master Terms of Use and published it to the doc store; the
      // redirect permanently shadowed it. The salon Terms of Service row
      // keeps its own URL.)
      // (Removed 2026-10-23, front-doors fix: the retired-trio rules that
      // stood here — /pet-education → /pawzsly-u, /pet-education/articles
      // → /pawzsly-u, /pet-education/care-sheets → /learn — predated the
      // 2026-10-21 directive above and silently reversed it: the article
      // library's own home page never rendered, chaining instead to
      // /learn. Under the governing directive /pet-education IS the
      // article home and its page renders; the two legacy subpaths land
      // on that home in one hop.)
      { source: "/pet-education/articles", destination: "/pet-education", permanent: true },
      { source: "/pet-education/care-sheets", destination: "/pet-education", permanent: true },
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

export default withSentryConfig(nextConfig, {
  org: "all-about-pawz-llc",
  project: "allaboutpawz",
  // Source-map upload auth comes from the environment (Vercel / CI), never
  // from a committed value. Without it the build still succeeds; stack
  // traces just stay minified.
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: true,
});
