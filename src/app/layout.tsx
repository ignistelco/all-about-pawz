import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { CONSENT_BOOT_SCRIPT } from "@/components/consent/consent-boot";
import { CookieConsent } from "@/components/consent/CookieConsent";
import { GoogleAnalytics } from "@/components/consent/GoogleAnalytics";
import { GtmContainer } from "@/components/consent/GtmContainer";
import { PostHogProvider } from "./providers";
import PawzslyDrawer from "@/components/site/pawzsly-drawer";
import ImpersonationBanner from "@/components/pawz/admin/ImpersonationBanner";
import FlagAnnouncement from "@/components/pawz/admin/FlagAnnouncement";
import { Clarity } from "@/components/analytics/Clarity";
import { SITE_URL } from "@/lib/site-url";
import { localBusinessSchema, BUSINESS } from "@/lib/business";

// ---------------------------------------------------------------------------
// Google tags — installed exactly where Google's install snippets demand:
// "as high in the <head> of the page as possible", AFTER the Consent Mode v2
// defaults (consent-boot.ts) so the tags boot cookie-less while the visitor
// has not opted in. This is Google's documented Consent Mode v2 pattern and
// what Tag Assistant / the GA4 & GTM installation checkers detect.
//
// The IDs are PUBLIC values (they appear in every page's HTML by design —
// Google's own snippet ships the measurement ID in plain text), so they are
// hardcoded as DEFAULTS here: the tags fire on every deployment with zero
// environment configuration. Env vars still override if the owner ever
// re-points them.
// ---------------------------------------------------------------------------
// GTM REMOVED (owner decision 2026-10-23): the GTM-WT35373V container
// was empty (no tags configured) and consent-gated into uselessness —
// dead weight on every page. GA4 direct is the measurement path,
// loaded only after an analytics grant by the consent-gated loader
// in GoogleAnalytics.tsx. If a real tag plan appears, GTM returns
// as a normal install.

// Organization + WebSite + LocalBusiness structured data (server-rendered
// JSON-LD on every page). The LocalBusiness blob carries the full NAP
// (name/address/phone), areaServed across Shelby County, opening hours,
// and sameAs links to social profiles — the foundation for local SEO
// entity recognition. Generated in /lib/business.ts so the footer, the
// top local bar, and external citations all use IDENTICAL wording.
const SITE_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: BUSINESS.name,
      legalName: BUSINESS.legalName,
      url: SITE_URL,
      logo: `${SITE_URL}/AaPAWZFOOGTERLOGOTRANAPARENT.png`,
      slogan: BUSINESS.tagline,
      sameAs: BUSINESS.sameAs,
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: BUSINESS.name,
      url: SITE_URL,
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    localBusinessSchema(),
  ],
};

// The marketplace voice (owner directive: the single-store salon identity —
// "Luxury Dog Grooming & Spa", Memphis store framing — is dead everywhere).
const SITE_DESCRIPTION =
  "A global marketplace for the animals who make life better. Shop every kind of pet, book grooming and veterinary care, and learn from the All About Pawz education network.";

const BASE_METADATA: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "All About Pawz — A global marketplace for the animals who make life better.",
  description: SITE_DESCRIPTION,
  applicationName: "All About Pawz",
  manifest: "/manifest.webmanifest",
  icons: {
    // OWNER DIRECTIVE (2026-10-21): "the favicon is to be set at 512x" —
    // the largest of the owner's artwork set (the exact uploaded
    // android-chrome-512x512.png, byte-identical to /icons/icon-512.png) is
    // THE tab icon at its full 512×512 size; browsers scale it down, never
    // the tiny 16/32 renders. The root /favicon.ico was regenerated from the
    // SAME 512 artwork (16/32/48/256 multires) so the browser default
    // convention request can never resurrect the old paw icon. Cache-buster
    // d forces the swap past every cached variant.
    icon: [
      { url: "/icons/android-chrome-512x512.png?v=2026-10-21d", sizes: "512x512", type: "image/png" },
    ],
    apple: { url: "/icons/apple-touch-icon.png?v=2026-10-21d", sizes: "180x180", type: "image/png" },
    shortcut: "/favicon.ico?v=2026-10-21d",
  },
  openGraph: {
    type: "website",
    siteName: "All About Pawz",
    locale: "en_US",
    url: "/",
    title: "All About Pawz — A global marketplace for the animals who make life better.",
    description: SITE_DESCRIPTION,
    images: [
      {
        url: "/assets/og-image.png",
        width: 1344,
        height: 768,
        alt: "All About Pawz — A global marketplace for the animals who make life better.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "All About Pawz — A global marketplace for the animals who make life better.",
    description: SITE_DESCRIPTION,
    images: ["/assets/og-image.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true },
  },
  // No root-level canonical — each page self-canonicals via its own
  // metadata.alternates.canonical. The previous `canonical: "/"` made
  // every page without its own metadata tell Google "my canonical is the
  // homepage" — causing interior pages (policies, products, categories)
  // to be de-indexed. Removed per owner directive.
};

// Site-default SEO managed in the admin CMS ("Update SEO" quick action →
// cms_seo, scope 'site_default') overrides the built-in defaults above.
// Until this reader existed, saving SEO in the admin changed nothing on
// the site. Any read failure or missing row falls back to BASE_METADATA —
// a page must never fail to render because SEO lookup failed. The CMS's
// canonical_url is deliberately NOT applied at the root (see the
// no-root-canonical note in BASE_METADATA).
//
// PER-RENDER TAX + OUTAGE FIX (2026-10-24): this read used to run as a raw
// pgQuery on EVERY dynamic render of EVERY route — a pure per-pageview
// database tax (the same rows answer every request). Now:
//   1. cached() — 5-minute process TTL, so a pageview storm costs one
//      query per 5 min instead of one per render;
//   2. pgQueryResilient — the reader's rows ride the pg layer's
//      last-known-good snapshot (30 min), so a database episode serves
//      the last-known SEO instead of degrading every page's metadata;
//   3. BASE_METADATA stays the terminal fallback (cached() never caches
//      a rejection, so recovery is automatic).
type SiteSeoRow = {
  meta_title: string | null; meta_description: string | null;
  og_title: string | null; og_description: string | null;
  og_image_url: string | null; twitter_card: string | null;
};

async function readSiteSeoUncached(): Promise<SiteSeoRow | null> {
  const { pgQueryResilient } = await import("@/lib/pg");
  const { TENANT_ID } = await import("@/lib/crm/enterprise");
  const rows = await pgQueryResilient<SiteSeoRow>(
    `SELECT meta_title, meta_description, og_title, og_description, og_image_url, twitter_card
       FROM public.cms_seo
      WHERE tenant_id = $1 AND scope = 'site_default'
      ORDER BY updated_at DESC
      LIMIT 1`,
    [TENANT_ID()],
    { maxStaleMs: 30 * 60_000 },
  );
  return rows[0] ?? null;
}

export async function generateMetadata(): Promise<Metadata> {
  try {
    const { cached } = await import("@/lib/cache");
    const seo = await cached("cms:site-seo:v1", 5 * 60_000, readSiteSeoUncached);
    if (!seo) return BASE_METADATA;
    const title = seo.meta_title || (BASE_METADATA.title as string);
    const description = seo.meta_description || SITE_DESCRIPTION;
    return {
      ...BASE_METADATA,
      title,
      description,
      openGraph: {
        ...BASE_METADATA.openGraph,
        title: seo.og_title || title,
        description: seo.og_description || description,
        images: seo.og_image_url
          ? [{ url: seo.og_image_url, alt: seo.og_title || title }]
          : BASE_METADATA.openGraph?.images,
      },
      twitter: {
        ...BASE_METADATA.twitter,
        title: seo.og_title || title,
        description: seo.og_description || description,
        images: seo.og_image_url ? [seo.og_image_url] : BASE_METADATA.twitter?.images,
        card: (seo.twitter_card as "summary" | "summary_large_image" | null) || "summary_large_image",
      },
    };
  } catch {
    return BASE_METADATA;
  }
}

// Desktop-mode phones ("Request desktop site" in Chrome/Firefox on Android,
// "Request Desktop Website" in iOS Safari) force a 980–1024px layout viewport
// while the page is squeezed onto a ~414px screen: every lg: breakpoint fires
// and the pricing cards render three-squeezed-wide with unreadable type.
// This inline script (runs before first paint) tags those sessions on the
// <html> element so the dm-phone CSS in globals.css can serve the real mobile
// layout. Ordinary desktops never match (no phone token in a desktop UA),
// ordinary phones never match (narrow viewport) — the class appears only on
// a phone UA at desktop width. NOTE: the Android test must NOT require the
// "Mobile" UA token — desktop-mode Chrome on Android drops that token, so
// the old /Android/ + /Mobile/ test could never fire for the exact sessions
// this hack exists for. The width gate below is the discriminator.
const DESKTOP_MODE_PHONE_SCRIPT = `(function(){try{
var ua=navigator.userAgent;
var phone=/iPhone|iPod/.test(ua)||/Android/.test(ua)||/Windows Phone|BlackBerry|Opera Mini|IEMobile/.test(ua);
if(!phone)return;
var root=document.documentElement;
var apply=function(){
var w=root.clientWidth||window.innerWidth;
if(w>=768){root.classList.add('dm-phone');root.style.setProperty('--dm-zoom',String(Math.min(2.6,w/430)));}
};
apply();
window.addEventListener('resize',apply);
window.addEventListener('orientationchange',function(){setTimeout(apply,250)});
}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* 1. Cookie consent boot — MUST run before first paint and before any
            tag fires: sets Google Consent Mode v2 defaults (all optional
            cookies denied) and restores a saved choice from the
            pawz_cookie_consent cookie so returning visitors see no banner. */}
        <script dangerouslySetInnerHTML={{ __html: CONSENT_BOOT_SCRIPT }} />
        {/* 2. NO tag loads here (owner ruling 2026-10-24; Cookie &
            Tracking Policy §5.1: an Analytics Technology shall not load
            until the User has affirmatively consented). The GA4 tag is
            injected by <GoogleAnalytics /> at the first moment a granted
            analytics state exists — a saved choice or a live grant —
            and never before a decision. No script, no hit, no ping. */}
        {/* 3. Google Tag Manager REMOVED (owner decision 2026-10-23): the
            container was empty and consent-gated into uselessness. GA4
            direct above is the measurement path. */}
        <script dangerouslySetInnerHTML={{ __html: DESKTOP_MODE_PHONE_SCRIPT }} />
        {/* Google Fonts stylesheet REMOVED (owner ruling 2026-10-22,
            build-critical): the Playfair Display / Lato / Great Vibes
            stylesheet link that lived here loaded on every page and the
            Google Fonts machinery was failing builds. The site's type
            system is Inter only (globals.css tokens name Inter with
            system fallbacks); no font stylesheet is loaded here. */}
      </head>
      <body className="antialiased">
        {/* PostHog (product analytics) — initialized client-side only after
            analytics consent; autocapture + $pageview + the shared track()
            fan-out all flow through it. */}
        <ImpersonationBanner />
        <FlagAnnouncement flagKey="maintenance_banner" tone="alert" />
        <PostHogProvider>{children}</PostHogProvider>
        {/* The ONE AI drawer — the owner's reference design ("Hello from
            Pawzsly." / ASK PAWZSLY / BOOK CARE / START TRIAGE), ported
            exactly from shop-landing (1).html. It opens from every
            "pawzsly:open" dispatcher (both headers' hamburgers, the mobile
            bar, the hero/story CTAs) on every page of the site. */}
        <PawzslyDrawer />
        <Toaster />
        {/* Cookie consent: load-time banner + Consent Management Center */}
        <CookieConsent />
        {/* Consent Mode v2 forwarder, cookie collector + GA4 page_view hits */}
        <GoogleAnalytics />
        {/* Tag Manager gateway — the consent-gated container through
            which Analytics and Advertising technologies are delivered */}
        <GtmContainer />
        {/* Microsoft Clarity (session recordings + heatmaps) — consent-gated */}
        <Clarity />
        {/* Organization + WebSite structured data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(SITE_JSON_LD) }}
        />
      </body>
    </html>
  );
}
