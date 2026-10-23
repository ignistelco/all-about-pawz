"use client";

import { PageHeader } from "@/components/ads/ui";
import { MetricView } from "@/components/ads/metric-view";

// Performance Metrics (AA2) — real ad_analytics numbers.
export default function MetricPage() {
  return (
    <div>
      <PageHeader
        title="Performance Metrics"
        description="From your campaigns' recorded delivery — impressions, clicks, conversions, and spend as serve wrote them."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Analytics", href: "/ads/analytics" },
          { label: "Metrics" },
        ]}
      />
      <MetricView metric="impressions" />
    </div>
  );
}
