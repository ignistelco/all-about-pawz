import type { Metadata } from "next";
import { DesignChrome } from "@/components/site/design-chrome";

// Prerender scope (owner doctrine, 2026-10-22): docs surfaces render
// on demand — only the public content surface (~422 pages: footer,
// canonical, category/subcategory) is statically prerendered.
export const dynamic = "force-dynamic";

// The Help Center shares the GLOBAL DESIGN chrome (2026-10-20): the
// design header (hamburger = Pawzsly AI from the left, account + bag in
// the header) and the one global footer.
//
// Fonts/colors (owner ruling 2026-10-20: "You're using the wrong goddamn
// fonts"): NO private font stack — the band and the content column carry
// the .hc-scope token class, which resolves to the SITE's global design
// language (white ground, ink #17191c, teal #087b72 accents, Inter
// display + Inter sans body) exactly like the front page.

export const metadata: Metadata = {
  title: "Help Center | All About Pawz",
  description:
    "How-to guides, policies and support for every All About Pawz audience.",
};

export default function DocsLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <DesignChrome>
      <div className="hc-scope flex w-full flex-col bg-background text-foreground">
        {children}
      </div>
    </DesignChrome>
  );
}
