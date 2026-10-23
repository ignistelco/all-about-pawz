"use client";

import { PageHeader } from "@/components/ads/ui";
import { TiersView } from "@/components/ads/tiers-view";

// Account Tier System (AB7) — published tiers and the account's real
// standing from lifetime spend.

export default function TiersPage() {
  return (
    <div>
      <PageHeader
        title="Account Tier"
        description="Your tier advances with lifetime ad spend. Benefits unlock automatically at each threshold."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Account Tier" },
        ]}
      />
      <TiersView />
    </div>
  );
}
