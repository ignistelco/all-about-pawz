"use client";

import { PageHeader } from "@/components/ads/ui";
import { ForecastsView } from "@/components/ads/programmatic-view";

// Inventory (Y13/U19) — placement inventory and the forecasting
// engine's availability.
export default function InventoryPage() {
  return (
    <div>
      <PageHeader
        title="Inventory"
        description="Placement inventory, rate-card prices, and forecast availability for the next 14 days."
        breadcrumbs={[{ label: "Ad Center", href: "/ads" }, { label: "Inventory" }]}
      />
      <ForecastsView />
    </div>
  );
}
