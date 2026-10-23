"use client";

import { PageHeader } from "@/components/ads/ui";
import { TiersView } from "@/components/ads/tiers-view";

// Tier Status (AB7) — current tier and progress to the next.
export default function TierStatusPage() {
  return (
    <div>
      <PageHeader
        title="Tier Status"
        description="Where your account stands and what the next tier takes."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Account Tier", href: "/ads/account/tiers" },
          { label: "Status" },
        ]}
      />
      <TiersView />
    </div>
  );
}
