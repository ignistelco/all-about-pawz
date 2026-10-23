"use client";

import { PageHeader } from "@/components/ads/ui";
import { AutomationsManager } from "@/components/ads/automations-manager";

// Automated Promotional Suite (W7) — the promotional side of the same
// rule store: rules whose action fires a promotion.
export default function RulesPage() {
  return (
    <div>
      <PageHeader
        title="Promotional Rules"
        description="Automation rules for promotions — the same rule store as Automated Rules, promotion actions first."
        breadcrumbs={[{ label: "Ad Center", href: "/ads" }, { label: "Promotional Rules" }]}
      />
      <AutomationsManager promotional />
    </div>
  );
}
