import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { redirect } from "next/navigation";
import { DesignChrome } from "@/components/site/design-chrome";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { getCurrentUser } from "@/lib/auth/server";
import "../../devportal.css";

// The dashboard renders in the Developer Portal type system, scoped
// under .devdocs-scope — the same scope the docs surface uses — so its
// tokens and utilities resolve.
//
// FONTS (owner ruling 2026-10-22, build-critical): the next/font/google
// loaders that lived here are REMOVED — build-time font fetches fail
// cold builds (Turbopack/Next 16.1.3, see the (portals)/layout.tsx
// precedent). Inter — the one approved typeface — loads via a plain
// Google Fonts stylesheet <link> (the portals pattern) and is pinned
// into --font-inter via inline style. NOT re-linked, flagged for the
// owner: JetBrains Mono and Space Grotesk are not Inter, so per the
// Inter-only law they are not loaded; their variables are pinned to
// deterministic fallbacks (generic mono stack; Inter for display).
const DEVPORTAL_FONT_CSS =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap";

const fontVars = {
  "--font-inter": "'Inter'",
  "--font-jetbrains-mono": "ui-monospace, SFMono-Regular, Menlo, monospace",
  "--font-space-grotesk": "'Inter'",
} as CSSProperties;

export const metadata: Metadata = {
  title: "Developer Dashboard · All About Pawz",
  description:
    "Manage your All About Pawz API keys, webhooks, and usage.",
};

export const dynamic = "force-dynamic";

/**
 * Developer dashboard layout — the imported dev portal (musixkube/devportal)
 * wrapped in the site chrome, per the portal ruling: the dashboard keeps its
 * own shell (sidebar, header) but lives inside the platform's DesignChrome
 * (design header + newsletter band + global footer).
 *
 * The auth gate is a single server-side session check: signed-out visitors
 * are redirected to the developer sign-in, which returns them here.
 */
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/developers/signin?next=/developers/dashboard");
  }
  return (
    <DesignChrome>
      <div className="devdocs-scope w-full" style={fontVars}>
        <link rel="stylesheet" href={DEVPORTAL_FONT_CSS} />
        <DashboardShell>{children}</DashboardShell>
      </div>
    </DesignChrome>
  );
}
