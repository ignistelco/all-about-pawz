"use client";

import { PageHeader } from "@/components/ads/ui";
import { GroupsManager } from "@/components/ads/groups-manager";

// Ad Group Setup (Y12) — all ad groups across the account's campaigns.

export default function GroupsPage() {
  return (
    <div>
      <PageHeader
        title="Ad Groups"
        description="Every ad group — the placements and targeting serve evaluates per campaign."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Ad Groups" },
        ]}
      />
      <GroupsManager />
    </div>
  );
}
