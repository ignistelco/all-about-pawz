"use client";

import { PageHeader } from "@/components/ads/ui";
import { AutomationsManager } from "@/components/ads/automations-manager";

// Fan Marketing Automation (W6) — trigger/action rules over
// ad_automations.
export default function AutomatedRulesPage() {
  return (
    <div>
      <PageHeader
        title="Automated Rules"
        description="Rules that watch your campaigns' metrics and act — notify, pause, adjust budget, or fire a promotion."
        breadcrumbs={[{ label: "Ad Center", href: "/ads" }, { label: "Automated Rules" }]}
      />
      <AutomationsManager />
    </div>
  );
}
