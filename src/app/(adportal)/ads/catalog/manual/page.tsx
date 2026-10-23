"use client";

import { PageHeader } from "@/components/ads/ui";
import { CatalogFeedsManager } from "@/components/ads/catalog-feeds-manager";

// Catalog Setup — manual method (AC2).
export default function CatalogManualPage() {
  return (
    <div>
      <PageHeader
        title="Catalog — Manual"
        description="A catalog you fill product by product."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Catalog", href: "/ads/catalog" },
          { label: "Manual" },
        ]}
      />
      <CatalogFeedsManager />
    </div>
  );
}
