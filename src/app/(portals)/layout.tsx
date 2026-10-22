import type { CSSProperties } from "react";
import { QueryProvider } from "@/components/providers/QueryProvider";
import { PortalThemeApplier } from "@/components/pawz/PortalThemeApplier";

// Prerender scope (owner doctrine, 2026-10-22): authenticated interiors
// are never statically prerendered — the build generates the public
// site only. Every portal page is session-gated; this changes
// build/render mode only, never what a signed-in user sees.
export const dynamic = "force-dynamic";

// ============================================================================
// (portals) route-group layout — shared chrome for the All About Pawz portals
// (admin OS, groomer station, customer portal) and the five bifurcated auth
// pages. Loads the portal fonts and applies the scoped .pawz-theme token set
// so the public website's root tokens are never touched.
//
// Fonts load via a Google Fonts stylesheet <link> (the same pattern the root
// layout uses for the public site), NOT next/font/google: Turbopack in
// Next.js 16.1.3 fails cold builds on next/font/google — the generated font
// CSS points at @vercel/turbopack-next/internal/font/google/font with
// fonts.gstatic.com/l/font?kit= URLs and the build dies with "Module not
// found: Can't resolve '@vercel/turbopack-next/internal/font/google/font'"
// + "next/font/google queries have exactly one entry" (16 errors, Hanken
// Grotesk module). Same families, same weights, same CSS variables
// (--font-bar / --font-sans) — only the loader changed.
//
// The layout itself stays a SERVER component (the shell is static HTML).
// The QueryProvider is the one client boundary: it gives every portal page
// the client-side data layer (stale-while-revalidate queries against the
// /api routes) so no render path ever waits on the database — cached data
// paints instantly, fresh data arrives in the background.
// ============================================================================

/* Montserrat — sidebar + topbar (--font-bar); Hanken Grotesk — canvas /
 * content (--font-sans). Weights 400/500/600/700, display=swap — identical
 * to the previous next/font/google configuration.
 * NOTE: The client spec calls for Laski Sans Regular (commercial, Type
 * Network). Hanken Grotesk is the closest free humanist alternative. */
const PORTAL_FONT_CSS =
  "https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700&family=Montserrat:wght@400;500;600;700&display=swap";

const fontVars = {
  "--font-bar": "'Montserrat'",
  "--font-sans": "'Hanken Grotesk'",
} as CSSProperties;

export default function PortalsLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="pawz-theme" style={fontVars}>
      <link rel="stylesheet" href={PORTAL_FONT_CSS} />
      {/* The ONE theme application point: stamps the signed-in user's saved
          band/sidebar color on this root for every portal under the group. */}
      <PortalThemeApplier />
      <QueryProvider>{children}</QueryProvider>
    </div>
  );
}
