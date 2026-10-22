import { DM_Sans } from "next/font/google";
import "./globals.css";

// Prerender scope (owner doctrine, 2026-10-22): authenticated interiors
// are never statically prerendered — the build generates the public
// site only. Every Ad Center page is session-gated; this changes
// build/render mode only, never what a signed-in user sees.
export const dynamic = "force-dynamic";

const dmSans = DM_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

/**
 * Ad portal route group layout — the entire All About Pawz Ad Center
 * (the imported ad engine shell, serving /ads/*).
 *
 * Each ad page renders its own <TopBar/> chrome from
 * @/components/ads/top-bar. The scoped globals.css (theme variables under
 * `.adp-root`) provides the dark dashboard surface + DM Sans without
 * leaking into the main application's :root variables.
 */
export default function AdsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div
      className={`${dmSans.variable} ${dmSans.className} adp-root antialiased bg-background text-foreground`}
    >
      {children}
    </div>
  );
}
