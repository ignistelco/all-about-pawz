import type { Metadata } from "next";
import { PortalBandLayout } from "@/components/help-center/portal-band-layout";
import { helpCenterData } from "@/lib/help-center/data";

// Help document pages: the buyer Help portal's own mega-menu band (Help
// sections/articles only) over the shared document design.

// Prerender scope (owner doctrine, 2026-10-22): docs surfaces render
// on demand — only the public content surface (~422 pages: footer,
// canonical, category/subcategory) is statically prerendered.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Help | All About Pawz",
  description: "How-to guides and buyer help for All About Pawz.",
};

export default function HelpDocsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const view = helpCenterData();
  return (
    <PortalBandLayout sections={view.sections} articles={view.articles}>
      {children}
    </PortalBandLayout>
  );
}
