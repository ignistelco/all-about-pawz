"use client";

import { PageHeader } from "@/components/ads/ui";
import { CampaignStrategy } from "@/components/ads/campaign-strategy";

// Budget Strategy Configuration (Y6) — each campaign's budget strategy
// and tier, stored on the campaign row through the campaign PATCH.

export default function BudgetStrategyPage() {
  return (
    <div>
      <PageHeader
        title="Budget Strategy"
        description="How each campaign's budget is worked — strategy and tier, saved on the campaign itself."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Budget Strategy" },
        ]}
      />
      <CampaignStrategy mode="strategy" />
    </div>
  );
}
