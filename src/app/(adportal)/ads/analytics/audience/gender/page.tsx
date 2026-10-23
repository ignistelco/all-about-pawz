"use client";

import { PageHeader } from "@/components/ads/ui";
import { AudienceInsightsView } from "@/components/ads/audience-insights-view";

// Audience Insights (Z3) — facet counts from the account's real
// saved audiences and their delivery.
export default function AudienceAnalyticsPage() {
  return (
    <div>
      <PageHeader
        title="Audience Insights"
        description="How your audiences break down and what they have received."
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
