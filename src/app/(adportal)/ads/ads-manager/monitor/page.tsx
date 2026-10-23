"use client";

import { PageHeader } from "@/components/ads/ui";
import { MetricView } from "@/components/ads/metric-view";

// Advertising Operations Manager (W9) — the operations view of live
// delivery: totals and per-placement delivery from the real analytics
// contract, the same numbers the analytics section reports.

export default function MonitorPage() {
  return (
    <div>
      <PageHeader
        title="Monitor"
        description="Live delivery across placements — impressions, clicks, and spend as serve records them."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Ads Manager", href: "/ads/ads-manager" },
          { label: "Monitor" },
        ]}
      />
      <MetricView metric="delivery" />
    </div>
  );
}
