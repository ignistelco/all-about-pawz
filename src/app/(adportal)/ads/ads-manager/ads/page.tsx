"use client";

import { PageHeader } from "@/components/ads/ui";
import { LibraryTools } from "@/components/ads/library-tools";

// Ads (W9) — every creative the account runs, with its real delivery,
// from the creative library contract.
export default function AdsManagerAdsPage() {
  return (
    <div>
      <PageHeader
        title="Ads"
        description="The ads themselves — each creative and what it has delivered."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Ads Manager", href: "/ads/ads-manager" },
          { label: "Ads" },
        ]}
      />
      <LibraryTools />
    </div>
  );
}
