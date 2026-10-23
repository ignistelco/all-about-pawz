"use client";

import { PageHeader } from "@/components/ads/ui";
import { SplitTestManager } from "@/components/ads/splits-manager";

// Split Testing (Y4) — real variant management over ad_campaign_splits.
// Replaces the fabricated template step that stood here.

export default function SplitTestPage() {
  return (
    <div>
      <PageHeader
        title="Split Testing"
        description="Assign a campaign's creatives to weighted variants. Serve assigns each viewer a variant and per-creative analytics measure the test."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Split Testing" },
        ]}
      />
      <SplitTestManager />
    </div>
  );
}
