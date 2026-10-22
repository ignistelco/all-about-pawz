import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { DocsShell } from "@/components/devdocs/DocsShell";
import { DesignChrome } from "@/components/site/design-chrome";
import { devdocsAll, devdocsGroups } from "@/lib/devdocs/data";

// Prerender scope (owner doctrine, 2026-10-22): docs surfaces render
// on demand — only the public content surface (~422 pages: footer,
// canonical, category/subcategory) is statically prerendered.
export const dynamic = "force-dynamic";

// The Developer docs live INSIDE the site chrome (DesignChrome: design
// header + newsletter band + global footer), per the portal ruling. The
// docs keep their own type system — Inter body, JetBrains Mono code,
// Space Grotesk display — scoped under .devdocs-scope, and their own
// rail (search, tree, sign in, key CTA). No second branded header.

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
});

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
      <div
        className={`${inter.variable} ${jetbrainsMono.variable} ${spaceGrotesk.variable} devdocs-scope w-full`}
      >
        <DocsShell groups={groups} index={index}>
          {children}
        </DocsShell>
      </div>
    </DesignChrome>
  );
}
