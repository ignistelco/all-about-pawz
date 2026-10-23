"use client";

import { PageHeader } from "@/components/ads/ui";
import { AccountSettingsForm } from "@/components/ads/settings-form";

// Notification Preferences (AC4) — which event types land in the inbox.
export default function NotificationSettingsPage() {
  return (
    <div>
      <PageHeader
        title="Notification Preferences"
        description="Choose which ad account events create notifications."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Notifications", href: "/ads/account/notifications" },
          { label: "Preferences" },
        ]}
      />
      <AccountSettingsForm kind="notifications" />
    </div>
  );
}
