"use client";

import { PageHeader } from "@/components/ads/ui";
import { RebatesManager } from "@/components/ads/rebates-manager";

// Rebates on the billing desk (Y11) — the same ad_rebates offers the
// campaign flow manages, where billing work happens.

export default function BillingRebatesPage() {
  return (
    <div>
      <PageHeader
        title="Rebates"
        description="Rebate offers on your ad account — percent-off, account credit, and bonus-impression offers."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Billing", href: "/ads/billing" },
          { label: "Rebates" },
        ]}
      />
      <RebatesManager />
    </div>
  );
}
