"use client";

import { PageHeader } from "@/components/ads/ui";
import { NotificationsList } from "@/components/ads/notifications-list";

// Notification System (AC4) — the account's real notification inbox.
export default function AccountNotificationsPage() {
  return (
    <div>
      <PageHeader
        title="Notifications"
        description="Billing runs, verification decisions, and campaign events for this ad account."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Notifications" },
        ]}
      />
      <NotificationsList />
    </div>
  );
}
