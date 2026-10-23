"use client";

import { PageHeader } from "@/components/ads/ui";
import { CatalogFeedsManager } from "@/components/ads/catalog-feeds-manager";

// Catalog Setup — Shopify method (AC2).
export default function CatalogShopifyPage() {
  return (
    <div>
      <PageHeader
        title="Catalog — Shopify"
        description="Sync a catalog from a Shopify store."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Catalog", href: "/ads/catalog" },
          { label: "Shopify" },
        ]}
      />
      <CatalogFeedsManager />
    </div>
  );
}
