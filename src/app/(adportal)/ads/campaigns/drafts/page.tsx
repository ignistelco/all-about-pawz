"use client";

import { PageHeader } from "@/components/ads/ui";
import { DraftsView } from "@/components/ads/drafts-view";

// Release Pipeline (O3) / Pre-Release Campaign Engine (P3) — draft
// campaigns and the stage each one has reached before launch.

export default function DraftsPage() {
  return (
    <div>
      <PageHeader
        title="Pre-Release Campaigns"
        description="Draft campaigns in the release pipeline — finish what's missing, then launch."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Pre-Release" },
        ]}
      />
      <DraftsView />
    </div>
  );
}
