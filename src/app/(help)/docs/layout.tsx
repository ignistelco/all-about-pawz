import type { Metadata } from "next";
import { DesignChrome } from "@/components/site/design-chrome";
import { HelpCenterHeader } from "@/components/help-center/header";
import { hcViewData } from "@/lib/help-center/data";

// The Help Center shares the GLOBAL DESIGN chrome (2026-10-20): the
// design header (hamburger = Pawzsly AI from the left, account + bag in
// the header), the one global footer, and the Help Center's own mega-menu
// band riding in the chrome's subNav slot.
//
// Fonts/colors (owner ruling 2026-10-20: "You're using the wrong goddamn
// fonts"): NO private font stack — the band and the content column carry
// the .hc-scope token class, which resolves to the SITE's global design
// language (white ground, ink #17191c, teal #087b72 accents, Georgia
// serif display + Inter sans body) exactly like the front page.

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
  const view = hcViewData("public");
  return (
    <DesignChrome
      subNav={
        <HelpCenterHeader sections={view.sections} articles={view.articles} />
      }
    >
      <div className="hc-scope flex w-full flex-col bg-background text-foreground">
        {children}
      </div>
    </DesignChrome>
  );
}
