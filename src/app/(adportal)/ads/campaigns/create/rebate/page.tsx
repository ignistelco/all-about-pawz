"use client";

import { PageHeader } from "@/components/ads/ui";
import { RebatesManager } from "@/components/ads/rebates-manager";

// Rebate Offer System (Y11) — real offers over ad_rebates, shared with
// the billing desk. Replaces the fabricated template step.

export default function RebatePage() {
  return (
    <div>
      <PageHeader
        title="Rebate Offers"
        description="Percent-off, credit, and bonus-impression offers on your ad account or a single campaign."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Rebate Offers" },
        ]}
      />
      <RebatesManager />
    </div>
  );
}
