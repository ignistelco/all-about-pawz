"use client";

import { PageHeader } from "@/components/ads/ui";
import { CapsManager } from "@/components/ads/caps-manager";

// Delivery Type & Frequency Capping (Y14) — Ads v2: frequency is
// determined automatically by each campaign's delivery tier and
// enforced by serve per viewer per day. This page lists the cap
// every campaign runs under.

export default function FrequencyCappingPage() {
  return (
    <div>
      <PageHeader
        title="Frequency Capping"
        description="How many times one viewer can see a campaign per day, set by its delivery tier. Serve enforces these caps on every request."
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
