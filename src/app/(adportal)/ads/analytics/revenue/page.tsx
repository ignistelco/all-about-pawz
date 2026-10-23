"use client";

import { PageHeader } from "@/components/ads/ui";
import { RevenueView } from "@/components/ads/revenue-view";

// Revenue (AA2) — not attributed on this platform; the honest surface.
export default function RevenuePage() {
  return (
    <div>
      <PageHeader
        title="Revenue"
        description="Attributed revenue is not tracked — here is what is real."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Analytics", href: "/ads/analytics" },
          { label: "Revenue" },
        ]}
      />
      <RevenueView kind="revenue" />
    </div>
  );
}
