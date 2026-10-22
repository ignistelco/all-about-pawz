import "./globals.css";

// Prerender scope (owner doctrine, 2026-10-22): authenticated interiors
// are never statically prerendered — the build generates the public
// site only. Every Ad Center page is session-gated; this changes
// build/render mode only, never what a signed-in user sees.
export const dynamic = "force-dynamic";

/**
 * Ad portal route group layout — the entire All About Pawz Ad Center
 * (the imported ad engine shell, serving /ads/*).
 *
 * Each ad page renders its own <TopBar/> chrome from
 * @/components/ads/top-bar. The scoped globals.css (theme variables under
 * `.adp-root`) provides the dark dashboard surface without leaking into
 * the main application's :root variables.
 *
 * FONT (owner ruling 2026-10-22, build-critical): the next/font/google
 * DM_Sans loader that lived here is REMOVED — build-time font fetches
 * fail cold builds (see the (portals)/layout.tsx precedent). DM Sans is
 * not the approved typeface (owner law: Inter only), so it is NOT
 * re-linked via stylesheet either; the scoped .adp-root stack in
 * globals.css ("DM Sans", ui-sans-serif, system-ui, sans-serif) now
 * resolves to its system fallbacks. FLAGGED for the owner: if the Ad
 * Center should render in Inter, change the --font-sans stack in
 * (adportal)/globals.css — a CSS decision, not a loader.
 */
export default function AdsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="adp-root antialiased bg-background text-foreground">
      {children}
    </div>
  );
}
