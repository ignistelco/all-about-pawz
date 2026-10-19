import type { Metadata } from "next";
import { Bebas_Neue, Barlow } from "next/font/google";
import { HelpCenterHeader } from "@/components/help-center/header";
import { HelpCenterFooter } from "@/components/help-center/footer";
import { hcUnionIndex, hcViewData } from "@/lib/help-center/data";

// The Help Center is its own surface: Bebas Neue display + Barlow body via
// next/font, scoped to this layout's wrapper. The main site keeps its
// Playfair/Lato voice: one design system per surface, no global font push.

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
    <div
      className={`${bebasNeue.variable} ${barlow.variable} hc-scope flex min-h-screen w-full flex-col bg-background text-foreground`}
    >
      <HelpCenterHeader sections={view.sections} articles={view.articles} index={index} />
      <div className="flex-1">{children}</div>
      <HelpCenterFooter />
    </div>
  );
}
