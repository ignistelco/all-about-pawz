"use client";

import { PageHeader } from "@/components/ads/ui";
import { SponsorsManager } from "@/components/ads/sponsors-manager";

// Direct Sponsor Campaign Manager (U18).
export default function SponsorsPage() {
  return (
    <div>
      <PageHeader
        title="Sponsor Campaigns"
        description="Direct sponsorships — the sponsor's identity and disclosure attached to a campaign."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Sponsors" },
        ]}
      />
      <SponsorsManager />
    </div>
  );
}
