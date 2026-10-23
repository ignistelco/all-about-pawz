"use client";

import { PageHeader } from "@/components/ads/ui";
import { MetricView } from "@/components/ads/metric-view";

// Campaign Analytics (AA1) — per-campaign delivery from ad_analytics.
export default function AnalyticsCampaignsPage() {
  return (
    <div>
      <PageHeader
        title="Campaign Analytics"
        description="Delivery per campaign — the same numbers the analytics dashboard totals."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Analytics", href: "/ads/analytics" },
          { label: "Campaigns" },
        ]}
      />
      <MetricView metric="impressions" />
    </div>
  );
}
