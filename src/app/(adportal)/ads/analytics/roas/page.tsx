"use client";

import { PageHeader } from "@/components/ads/ui";
import { RevenueView } from "@/components/ads/revenue-view";

// ROAS (AA2) — not computed without attributed revenue; honest surface.
export default function RoasPage() {
  return (
    <div>
      <PageHeader
        title="Return on Ad Spend"
        description="ROAS is not computed on this platform — here is why, and what is real."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Analytics", href: "/ads/analytics" },
          { label: "ROAS" },
        ]}
      />
      <RevenueView kind="roas" />
    </div>
  );
}
