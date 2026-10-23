"use client";

import { PageHeader } from "@/components/ads/ui";
import { CampaignStrategy } from "@/components/ads/campaign-strategy";

// Campaign Budget Optimization (Y5) — the CBO flag on each campaign:
// one campaign-level budget, or budgets per ad group.

export default function CboPage() {
  return (
    <div>
      <PageHeader
        title="Campaign Budget Optimization"
        description="Turn CBO on to manage one budget at campaign level; off, each ad group spends against its own budget."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Budget Optimization" },
        ]}
      />
      <CampaignStrategy mode="cbo" />
    </div>
  );
}
