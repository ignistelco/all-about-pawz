import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { DesignChrome } from "@/components/site/design-chrome";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { getCurrentUser } from "@/lib/auth/server";
import "../../devportal.css";

// The dashboard renders in the Developer Portal type system (Inter /
// JetBrains Mono / Space Grotesk), scoped under .devdocs-scope — the same
// scope the docs surface uses — so its tokens and utilities resolve.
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
      <div
        className={`${inter.variable} ${jetbrainsMono.variable} ${spaceGrotesk.variable} devdocs-scope w-full`}
      >
        <DashboardShell>{children}</DashboardShell>
      </div>
    </DesignChrome>
  );
}
