"use client";

import { PageHeader } from "@/components/ads/ui";
import { CampaignStrategy } from "@/components/ads/campaign-strategy";

// Budget Controls (Y5, redefined in the Ads v2 architecture) — a
// campaign carries a daily maximum and a lifetime maximum, and
// delivery stops the moment a cap is reached. Budgets live at
// campaign level only; there is no per-group budget and money is
// never moved between placements or campaigns. The panel below is
// the v2 Budget Controls surface (campaign-strategy.tsx, cbo mode):
// the maximums themselves, edited inline through the campaign
// PATCH against the launch rate snapshots serve charges.

export default function BudgetControlsPage() {
  return (
    <div>
      <PageHeader
        title="Budget Controls"
        description="Daily and lifetime maximums per campaign. Delivery stops when a cap is reached — caps are checked before every impression."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Budget Controls" },
        ]}
      />
      <CampaignStrategy mode="cbo" />
    </div>
  );
}
