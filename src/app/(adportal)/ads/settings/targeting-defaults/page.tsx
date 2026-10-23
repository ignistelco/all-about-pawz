"use client";

import { PageHeader } from "@/components/ads/ui";
import { AccountSettingsForm } from "@/components/ads/settings-form";

// Default Targeting Controls (Z2).
export default function TargetingDefaultsPage() {
  return (
    <div>
      <PageHeader
        title="Targeting Defaults"
        description="Default targeting for new audiences and campaigns on this ad account."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Settings", href: "/ads/settings" },
          { label: "Targeting Defaults" },
        ]}
      />
      <AccountSettingsForm kind="targeting_defaults" />
    </div>
  );
}
