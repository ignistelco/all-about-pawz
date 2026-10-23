"use client";

import { PageHeader } from "@/components/ads/ui";
import { CatalogFeedsManager } from "@/components/ads/catalog-feeds-manager";

// Catalog Manager (AC1/AC2) — the account's catalogs and their setup
// methods, over ad_catalog_feeds.

export default function CatalogPage() {
  return (
    <div>
      <PageHeader
        title="Catalog Manager"
        description="The product catalogs your commerce ads draw from — added manually, from a hosted feed, or from a Shopify store."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Catalog" },
        ]}
      />
      <CatalogFeedsManager />
    </div>
  );
}
