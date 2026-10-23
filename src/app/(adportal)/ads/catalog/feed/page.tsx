"use client";

import { PageHeader } from "@/components/ads/ui";
import { CatalogFeedsManager } from "@/components/ads/catalog-feeds-manager";

// Catalog Setup — hosted feed method (AC2).
export default function CatalogFeedPage() {
  return (
    <div>
      <PageHeader
        title="Catalog — Hosted Feed"
        description="Connect a hosted product feed as a catalog source."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Catalog", href: "/ads/catalog" },
          { label: "Hosted Feed" },
        ]}
      />
      <CatalogFeedsManager />
    </div>
  );
}
