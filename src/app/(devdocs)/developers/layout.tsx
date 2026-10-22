import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { DocsShell } from "@/components/devdocs/DocsShell";
import { DesignChrome } from "@/components/site/design-chrome";
import { devdocsAll, devdocsGroups } from "@/lib/devdocs/data";

// Prerender scope (owner doctrine, 2026-10-22): docs surfaces render
// on demand — only the public content surface (~422 pages: footer,
// canonical, category/subcategory) is statically prerendered.
export const dynamic = "force-dynamic";

// The Developer docs live INSIDE the site chrome (DesignChrome: design
// header + newsletter band + global footer), per the portal ruling. The
// docs keep their own type system scoped under .devdocs-scope, and their
// own rail (search, tree, sign in, key CTA). No second branded header.

// FONTS (owner ruling 2026-10-22, build-critical): the next/font/google
// loaders that lived here are REMOVED — build-time font fetches fail
// cold builds (Turbopack/Next 16.1.3, see the (portals)/layout.tsx
// precedent). Inter — the one approved typeface — loads via a plain
// Google Fonts stylesheet <link> (the portals pattern: runtime load,
// no build fetch) and is pinned into --font-inter via inline style.
// NOT re-linked, flagged for the owner: JetBrains Mono (code) and
// Space Grotesk (display) are not Inter, so per the Inter-only law they
// are not loaded at all; their variables are pinned to deterministic
// fallbacks (generic mono stack; Inter for display) instead of the
// real families.
const DEVDOCS_FONT_CSS =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap";

const fontVars = {
  "--font-inter": "'Inter'",
  "--font-jetbrains-mono": "ui-monospace, SFMono-Regular, Menlo, monospace",
  "--font-space-grotesk": "'Inter'",
} as CSSProperties;

export const metadata: Metadata = {
  title: {
    default: "All About Pawz Developers",
    template: "%s · All About Pawz Developers",
  },
  description:
    "Public APIs, integration guides and legal terms for third parties building on Pawz Shop.",
  alternates: { canonical: "/developers" },
};

export default async function DevelopersLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [groups, index] = await Promise.all([devdocsGroups(), devdocsAll()]);
  return (
    <DesignChrome>
      <div className="devdocs-scope w-full" style={fontVars}>
        <link rel="stylesheet" href={DEVDOCS_FONT_CSS} />
        <DocsShell groups={groups} index={index}>
          {children}
        </DocsShell>
      </div>
    </DesignChrome>
  );
}
