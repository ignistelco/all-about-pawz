"use client";

import { PageHeader } from "@/components/ads/ui";
import { ForecastsView } from "@/components/ads/programmatic-view";

// Placements & Inventory (Y13) — the live placement inventory with
// rates and the forecasting engine's availability per placement.

export default function PlacementsPage() {
  return (
    <div>
      <PageHeader
        title="Placements & Inventory"
        description="Every active placement, its rate-card price, and how much of its forecast inventory is still available."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Placements & Inventory" },
        ]}
      />
      <ForecastsView />
    </div>
  );
}
