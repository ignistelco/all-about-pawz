"use client";

import { PageHeader } from "@/components/ads/ui";
import { EstimatesTool } from "@/components/ads/estimates-tool";

// Budget Delivery Likelihood (Y8) — how likely the selected placements
// are to deliver a budget in the window, from the forecasting engine's
// booked-vs-projected inventory (or open-inventory competition where
// no forecast exists yet). The basis is stated on the surface.

export default function DeliveryLikelihoodPage() {
  return (
    <div>
      <PageHeader
        title="Delivery Likelihood"
        description="The chance your budget fully delivers on these placements in the window — computed from booked vs projected inventory."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Delivery Likelihood" },
        ]}
      />
      <EstimatesTool likelihoodOnly />
    </div>
  );
}
