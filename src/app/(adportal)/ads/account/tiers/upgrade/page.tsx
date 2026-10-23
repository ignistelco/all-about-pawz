"use client";

import { PageHeader } from "@/components/ads/ui";
import { TiersView } from "@/components/ads/tiers-view";

// Tier Upgrade (AB7) — tiers are earned with lifetime spend, never
// bought; this surface shows the path and the remaining distance.
export default function TierUpgradePage() {
  return (
    <div>
      <PageHeader
        title="Reaching the Next Tier"
        description="Tiers advance automatically as lifetime ad spend crosses each threshold — there is no upgrade to purchase."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Account Tier", href: "/ads/account/tiers" },
          { label: "Next Tier" },
        ]}
      />
      <TiersView />
    </div>
  );
}
