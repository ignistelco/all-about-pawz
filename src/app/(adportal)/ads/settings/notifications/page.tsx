"use client";

import { PageHeader } from "@/components/ads/ui";
import { AccountSettingsForm } from "@/components/ads/settings-form";

// Notification Preferences (AC4).
export default function SettingsNotificationsPage() {
  return (
    <div>
      <PageHeader
        title="Notification Preferences"
        description="Which ad account events create notifications."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Settings", href: "/ads/settings" },
          { label: "Notifications" },
        ]}
      />
      <AccountSettingsForm kind="notifications" />
    </div>
  );
}
