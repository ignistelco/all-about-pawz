import type { Metadata } from "next";
import { PortalBandLayout } from "@/components/help-center/portal-band-layout";
import { portalBandData } from "@/lib/help-center/data";

// Partner U document pages: each dedicated portal page carries its OWN
// mega-menu band — that portal's sections and articles only. The mega
// menu stays with the dedicated page; the four audiences never combine
// in one menu. Each portal page renders its own clean sidebar beneath.

// Prerender scope (owner doctrine, 2026-10-22): authenticated interiors
// are never statically prerendered — the build generates the public
// site only. Partner U document pages sit behind the partner gate;
// this changes build/render mode only.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Partner U | All About Pawz",
  description: "Education and operating guides for All About Pawz partners.",
};

export default async function PartnerUDocsLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ portal: string }>;
}>) {
  const { portal } = await params;
  const view = portalBandData(portal);
  return (
    <PortalBandLayout sections={view.sections} articles={view.articles}>
      {children}
    </PortalBandLayout>
  );
}
