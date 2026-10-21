import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { DocsShell } from "@/components/devdocs/DocsShell";
import { devdocsAll, devdocsGroups } from "@/lib/devdocs/data";

// The Developer Portal is its own surface: Inter body, JetBrains Mono code
// and Space Grotesk display (the devportal type system), scoped under
// .devdocs-scope. No Help Center chrome, no Bebas/Barlow, no mega menu.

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
    <div
      className={`${inter.variable} ${jetbrainsMono.variable} ${spaceGrotesk.variable} devdocs-scope w-full`}
    >
      <DocsShell groups={groups} index={index}>
        {children}
      </DocsShell>
    </div>
  );
}
