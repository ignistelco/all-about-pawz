import type { Metadata } from "next";
import { PortalBandLayout } from "@/components/help-center/portal-band-layout";
import { partnerCenterData } from "@/lib/help-center/data";

// Partner U document pages: the Partner U mega-menu band (partner
// sections/articles across all four portals) over the shared document
// design; each portal page renders its own clean sidebar beneath it.

export const metadata: Metadata = {
  title: "Partner U | All About Pawz",
  description: "Education and operating guides for All About Pawz partners.",
};

export default function PartnerUDocsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const view = partnerCenterData();
  return (
    <PortalBandLayout sections={view.sections} articles={view.articles}>
      {children}
    </PortalBandLayout>
  );
}
