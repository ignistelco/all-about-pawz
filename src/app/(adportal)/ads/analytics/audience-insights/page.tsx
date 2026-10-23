"use client";

import { PageHeader } from "@/components/ads/ui";
import { AudienceInsightsView } from "@/components/ads/audience-insights-view";

// Audience Insights (Z3).
export default function AnalyticsAudienceInsightsPage() {
  return (
    <div>
      <PageHeader
        title="Audience Insights"
        description="Audience facets, sizes, and delivered reach from the real audience store."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Analytics", href: "/ads/analytics" },
          { label: "Audience Insights" },
        ]}
      />
      <AudienceInsightsView />
    </div>
  );
}
