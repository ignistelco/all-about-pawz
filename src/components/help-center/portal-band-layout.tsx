import { DesignChrome } from "@/components/site/design-chrome";
import type { HCArticleMeta, HCSectionMeta } from "@/lib/help-center/data";

// The dedicated-portal chrome for document pages (Step 15): the global
// DesignChrome over the shared .hc-scope content column. Gate/landing
// pages do not use this layout; they render the plain DesignChrome.
//
// Owner directive 2026-10-21: the portal mega-menu band that used to
// ride under the header is abolished with every other secondary-nav
// strip — those destinations live in the header's hamburger
// site-navigation drawer now. The sections/articles props remain part
// of the call signature (callers pass their view data) but no band
// renders.

export function PortalBandLayout({
  children,
}: {
  sections: HCSectionMeta[];
  articles: HCArticleMeta[];
  children: React.ReactNode;
}) {
  return (
    <DesignChrome>
      <div className="hc-scope flex w-full flex-col bg-background text-foreground">
        {children}
      </div>
    </DesignChrome>
  );
}
