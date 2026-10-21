import { DesignChrome } from "@/components/site/design-chrome";
import { HelpCenterHeader } from "@/components/help-center/header";
import type { HCArticleMeta, HCSectionMeta } from "@/lib/help-center/data";

// The dedicated-portal chrome for document pages (Step 15): the global
// DesignChrome with the portal's OWN mega-menu band (its sections and
// articles only — the mega menu stays with the dedicated page), over the
// shared .hc-scope content column. Gate/landing pages do not use this
// layout; they render the plain DesignChrome.

export function PortalBandLayout({
  sections,
  articles,
  children,
}: {
  sections: HCSectionMeta[];
  articles: HCArticleMeta[];
  children: React.ReactNode;
}) {
  return (
    <DesignChrome
      subNav={<HelpCenterHeader sections={sections} articles={articles} />}
    >
      <div className="hc-scope flex w-full flex-col bg-background text-foreground">
        {children}
      </div>
    </DesignChrome>
  );
}
