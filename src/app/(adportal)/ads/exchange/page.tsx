"use client";

import { PageHeader } from "@/components/ads/ui";
import { ProgrammaticView } from "@/components/ads/programmatic-view";

// Programmatic SSP & Exchange (AC5) + Ad Marketplace (U17) — partners,
// deals, and listings over the real exchange tables.
export default function ExchangePage() {
  return (
    <div>
      <PageHeader
        title="Exchange & Marketplace"
        description="Registered exchange partners, your programmatic deals, and the inventory listed on the marketplace."
        breadcrumbs={[{ label: "Ad Center", href: "/ads" }, { label: "Exchange" }]}
      />
      <ProgrammaticView />
    </div>
  );
}
