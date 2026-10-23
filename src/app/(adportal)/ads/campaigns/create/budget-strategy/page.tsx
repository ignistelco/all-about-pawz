"use client";

import { PageHeader } from "@/components/ads/ui";
import { CampaignStrategy } from "@/components/ads/campaign-strategy";

// Budget Strategy Configuration (Y6) — each campaign's delivery
// tier beside the Y10 budget-tier recommendation its daily budget
// falls in. Recommendations are shown, never applied.

export default function BudgetStrategyPage() {
  return (
    <div>
      <PageHeader
        title="Budget Strategy"
        description="Each campaign's delivery tier and the budget tier its daily maximum falls in — a recommendation, never an automatic change."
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
