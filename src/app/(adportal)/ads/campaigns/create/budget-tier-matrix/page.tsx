"use client";

import { PageHeader } from "@/components/ads/ui";
import { BudgetTiersView } from "@/components/ads/budget-tiers-view";

// Budget Tier Matrix (Y10) — the same published tiers as a comparison
// grid: bands and what each band includes.

export default function BudgetTierMatrixPage() {
  return (
    <div>
      <PageHeader
        title="Budget Tier Matrix"
        description="Every published budget tier side by side — daily bands and included capabilities."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Budget Tier Matrix" },
        ]}
      />
      <BudgetTiersView matrix />
    </div>
  );
}
