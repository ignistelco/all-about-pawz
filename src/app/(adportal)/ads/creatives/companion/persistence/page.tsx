"use client";

import { PageHeader } from "@/components/ads/ui";
import { CompanionManager } from "@/components/ads/companion-manager";

// Companion Sync (Z7) — fallback coverage and persistence behavior are
// managed on the one companion surface.
export default function CompanionSubPage() {
  return (
    <div>
      <PageHeader
        title="Companion Sync"
        description="Companion images, sync markers, fallback coverage, and account behavior."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Creatives", href: "/ads/creatives" },
          { label: "Companion Sync", href: "/ads/creatives/companion" },
        ]}
      />
      <CompanionManager />
    </div>
  );
}
