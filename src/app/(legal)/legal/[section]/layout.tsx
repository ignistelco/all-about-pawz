import type { Metadata } from "next";
import { PortalBandLayout } from "@/components/help-center/portal-band-layout";
import { legalCenterData } from "@/lib/help-center/data";

// Legal Center document pages: the Legal portal's own mega-menu band
// (legal sections/articles only) over the shared document design.

export const metadata: Metadata = {
  title: "Legal Center | All About Pawz",
  description: "Terms, policies and agreements for All About Pawz.",
};

export default function LegalDocsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const view = legalCenterData();
  return (
    <PortalBandLayout sections={view.sections} articles={view.articles}>
      {children}
    </PortalBandLayout>
  );
}
