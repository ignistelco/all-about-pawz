"use client";

import { PageHeader } from "@/components/ads/ui";
import { CompanionManager } from "@/components/ads/companion-manager";

// Audio-Visual Companion Sync (Z7) — companion images, sync markers,
// fallback coverage, and account companion behavior.
export default function CompanionPage() {
  return (
    <div>
      <PageHeader
        title="Companion Sync"
        description="The visuals that accompany your audio ads — companion images, sync markers, and fallback behavior."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Creatives", href: "/ads/creatives" },
          { label: "Companion Sync" },
        ]}
      />
      <CompanionManager />
    </div>
  );
}
