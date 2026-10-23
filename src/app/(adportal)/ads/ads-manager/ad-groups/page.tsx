"use client";

import { PageHeader } from "@/components/ads/ui";
import { GroupsManager } from "@/components/ads/groups-manager";

// Ad Groups (Y12) — every ad group across the account's campaigns,
// with the placements and targeting serve evaluates.

export default function AdGroupsPage() {
  return (
    <div>
      <PageHeader
        title="Ad Groups"
        description="The groups inside your campaigns — placements, targeting, budgets, and status."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Ads Manager", href: "/ads/ads-manager" },
          { label: "Ad Groups" },
        ]}
      />
      <GroupsManager />
    </div>
  );
}
