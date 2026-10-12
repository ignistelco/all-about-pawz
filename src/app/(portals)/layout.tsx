import { QueryProvider } from "@/components/providers/QueryProvider";

// ============================================================================
// (portals) route-group layout — shared chrome for the All About Pawz portals
// (admin OS, groomer station, customer portal) and the five bifurcated auth
// pages. Uses system fonts (no next/font/google — Turbopack can't resolve
// Google Fonts in Next.js 16.1.3). Applies the scoped .pawz-theme token set
// so the public website's root tokens are never touched.
//
// The layout itself stays a SERVER component. The QueryProvider is the one
// client boundary: it gives every portal page the client-side data layer
// (stale-while-revalidate queries against the /api routes) so no render path
// ever waits on the database — cached data paints instantly, fresh data
// arrives in the background.
// ============================================================================

export default function PortalsLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="pawz-theme">
      <QueryProvider>{children}</QueryProvider>
    </div>
  );
}
