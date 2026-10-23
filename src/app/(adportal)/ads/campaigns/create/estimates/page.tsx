"use client";

import { PageHeader } from "@/components/ads/ui";
import { EstimatesTool } from "@/components/ads/estimates-tool";

// Estimated Results Calculator (Y9) — priced from the live rate card
// and the org's own delivery history via POST /api/ads/estimates.

export default function EstimatesPage() {
  return (
    <div>
      <PageHeader
        title="Estimated Results"
        description="What a budget buys on the selected placements, priced at the live rate card — the same prices serve bills at."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Estimated Results" },
        ]}
      />
      <EstimatesTool />
    </div>
  );
}
