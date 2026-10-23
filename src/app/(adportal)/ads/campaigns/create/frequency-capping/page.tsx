"use client";

import { PageHeader } from "@/components/ads/ui";
import { CapsManager } from "@/components/ads/caps-manager";

// Delivery Type & Frequency Capping (Y14) — the frequency caps serve
// enforces per viewer, listed across campaigns and editable here.

export default function FrequencyCappingPage() {
  return (
    <div>
      <PageHeader
        title="Frequency Capping"
        description="How many times one viewer can see a campaign in a window. Serve enforces these caps on every request."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Frequency Capping" },
        ]}
      />
      <CapsManager />
    </div>
  );
}
