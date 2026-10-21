// ---------------------------------------------------------------------------
// (marketing) route group — the new landing experience.
//
// The aapawz-landing design (imported 2026-10-20) carries its OWN chrome:
// announcement bar, header, mega menu, footer, and drawer. Mounting it in
// the (site) group would stack SiteChrome's drawer + footer on top of the
// landing's own — so / lives here, bare, while every other public route
// (/shop, /services, /pawzsly-u, …) keeps the shared SiteChrome.
//
// Root layout still provides everything site-wide: cookie consent, GA4/
// GTM/PostHog/Clarity analytics, the Pawzsly AI assistant, and Toaster.
// ---------------------------------------------------------------------------

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
