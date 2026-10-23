"use client";

import { PageHeader } from "@/components/ads/ui";
import { NotificationsList } from "@/components/ads/notifications-list";

// Notification System (AC4) — the ad account's inbox.
export default function NotificationsPage() {
  return (
    <div>
      <PageHeader
        title="Notifications"
        description="What has happened on your ad account."
        breadcrumbs={[{ label: "Ad Center", href: "/ads" }, { label: "Notifications" }]}
      />
      <NotificationsList />
    </div>
  );
}
