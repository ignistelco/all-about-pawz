"use client";

import { PageHeader } from "@/components/ads/ui";
import { GroupsManager } from "@/components/ads/groups-manager";

// Ad Group Setup (Y12) — create and manage ad groups.

export default function CreateGroupPage() {
  return (
    <div>
      <PageHeader
        title="Set Up an Ad Group"
        description="Ad groups carry the placements and targeting serve evaluates inside a campaign."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Ad Groups", href: "/ads/campaigns/groups" },
          { label: "Set Up" },
        ]}
      />
      <GroupsManager />
    </div>
  );
}
