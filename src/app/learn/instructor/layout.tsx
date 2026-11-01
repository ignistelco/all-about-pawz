import type { CSSProperties, ReactNode } from "react";
import { PortalThemeApplier } from "@/components/pawz/PortalThemeApplier";

// Prerender scope (owner doctrine, 2026-10-22): authenticated interiors
// are never statically prerendered — the build generates the public
// site only. This layout carries the route segment config for these
// pages (client components, which cannot export segment config
// themselves).
//
// Design (portal unification, owner directive 2026-10-26): the teach
// surfaces ride the SAME shell as every other portal — the .pawz-theme
// token set (the /ads Ad Center system: white bars, ink #171717,
// DM Sans canvas, Questrial headings) with the per-user appearance
// applier mounted, exactly as in (portals)/layout.tsx.
export const dynamic = "force-dynamic";

const fontVars = {
  "--font-bar": "'DM Sans'",
  "--font-sans": "'DM Sans'",
  "--font-display": "'Questrial'",
} as CSSProperties;

export default function LearnInstructorLayout({ children }: { children: ReactNode }) {
  return (
    <div className="pawz-theme min-h-screen bg-background text-foreground" style={fontVars}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <PortalThemeApplier />
      {children}
    </div>
  );
}
