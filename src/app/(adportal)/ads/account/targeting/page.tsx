"use client";

import { PageHeader } from "@/components/ads/ui";
import { AccountSettingsForm } from "@/components/ads/settings-form";

// Default Targeting Controls (Z2) — the account's default targeting
// document, pre-filled into new audiences and campaigns.

export default function AccountTargetingPage() {
  return (
    <div>
      <PageHeader
        title="Default Targeting Controls"
        description="The targeting new audiences and campaigns start from. Serve evaluates these per viewer."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Default Targeting" },
        ]}
      />
      <AccountSettingsForm kind="targeting_defaults" />
    </div>
  );
}
