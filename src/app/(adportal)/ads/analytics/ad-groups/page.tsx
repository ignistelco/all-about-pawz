"use client";

import { PageHeader } from "@/components/ads/ui";
import { GroupsManager } from "@/components/ads/groups-manager";

// Ad groups with their delivery settings (Y12/AA1).
export default function AnalyticsAdGroupsPage() {
  return (
    <div>
      <PageHeader
        title="Ad Groups"
        description="Every ad group and the targeting it delivers against."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Analytics", href: "/ads/analytics" },
          { label: "Ad Groups" },
        ]}
      />
      <GroupsManager />
    </div>
  );
}
