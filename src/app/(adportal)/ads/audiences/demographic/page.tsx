"use client";

import { PageHeader } from "@/components/ads/ui";
import { AudienceInsightsView } from "@/components/ads/audience-insights-view";

// Audience facet (Z3) — facet counts computed from the account's real
// saved audiences.
export default function AudienceFacetPage() {
  return (
    <div>
      <PageHeader
        title="Audience Insights"
        description="How your saved audiences break down — from the targeting they actually carry."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Audiences", href: "/ads/audiences" },
          { label: "Insights", href: "/ads/audiences/insights" },
        ]}
      />
      <AudienceInsightsView />
    </div>
  );
}
