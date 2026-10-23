"use client";

import { PageHeader } from "@/components/ads/ui";
import { AccountSettingsForm } from "@/components/ads/settings-form";

// Default Targeting Controls (Z2) — the account-level controls
// audiences inherit, over the real settings document.
export default function AudienceControlsPage() {
  return (
    <div>
      <PageHeader
        title="Audience Controls"
        description="The default targeting controls every new audience on this account starts from."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Audiences", href: "/ads/audiences" },
          { label: "Controls" },
        ]}
      />
      <AccountSettingsForm kind="targeting_defaults" />
    </div>
  );
}
