"use client";

import { PageHeader } from "@/components/ads/ui";
import { BudgetTiersView } from "@/components/ads/budget-tiers-view";

// Budget Tier Recommendations (Y10) — the platform's published tiers
// (ad_budget_tiers) and the tier a daily budget lands in.

export default function BudgetTiersPage() {
  return (
    <div>
      <PageHeader
        title="Budget Tiers"
        description="Published budget tiers and the recommendation for your daily budget."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Budget Tiers" },
        ]}
      />
      <BudgetTiersView />
    </div>
  );
}
