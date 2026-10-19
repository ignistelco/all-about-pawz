import type { Metadata } from "next";
import { Bebas_Neue, Barlow } from "next/font/google";
import { SiteChrome } from "@/components/site/site-chrome";
import { HelpCenterHeader } from "@/components/help-center/header";
import { hcUnionIndex, hcViewData } from "@/lib/help-center/data";

// The Help Center SHARES THE GLOBAL SITE CHROME (owner ruling 2026-10-19):
// the global left hamburger menu drawer, the user badge + account tan bar,
// and the same global footer as every other page. SiteChrome provides all
// of it; the Help Center's own mega-menu band rides in the chrome's subNav
// slot (the same slot /shop fills with its department row).
//
// Fonts: Bebas Neue display + Barlow body via next/font, scoped with the
// .hc-scope token class to the header band and the content column only —
// the variables are declared on this wrapper so both can read them, but
// the chrome itself keeps the main site's Playfair/Lato voice.

const bebasNeue = Bebas_Neue({
  variable: "--font-hc-display",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

const barlow = Barlow({
  variable: "--font-hc-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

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
  const index = hcUnionIndex();
  const view = hcViewData("public");
  return (
    <div className={`${bebasNeue.variable} ${barlow.variable} w-full`}>
      <SiteChrome
        subNav={
          <HelpCenterHeader
            sections={view.sections}
            articles={view.articles}
            index={index}
          />
        }
      >
        <div className="hc-scope flex w-full flex-col bg-background text-foreground">
          {children}
        </div>
      </SiteChrome>
    </div>
  );
}
