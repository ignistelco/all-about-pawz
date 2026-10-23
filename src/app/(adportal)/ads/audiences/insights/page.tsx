"use client";

import { PageHeader } from "@/components/ads/ui";
import { AudienceInsightsView } from "@/components/ads/audience-insights-view";

// Audience Insights (Z3).
export default function AudienceInsightsPage() {
  return (
    <div>
      <PageHeader
        title="Audience Insights"
        description="What your saved audiences target and the delivery they receive — computed from the audiences themselves."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Audiences", href: "/ads/audiences" },
          { label: "Insights" },
        ]}
      />
      <AudienceInsightsView />
    </div>
  );
}
