"use client";

import { PageHeader } from "@/components/ads/ui";
import { CampaignStrategy } from "@/components/ads/campaign-strategy";

// Paid Media Engine (W10) / Budget Optimization (Y5) — spend pacing
// against budget for every campaign, with delivery actions, all from
// the real campaigns + analytics contracts.

export default function OptimizePage() {
  return (
    <div>
      <PageHeader
        title="Optimize"
        description="Spend pacing across your campaigns — what is spent, what is left, and the delivery actions that change it."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Ads Manager", href: "/ads/ads-manager" },
          { label: "Optimize" },
        ]}
      />
      <CampaignStrategy mode="optimize" />
    </div>
  );
}
