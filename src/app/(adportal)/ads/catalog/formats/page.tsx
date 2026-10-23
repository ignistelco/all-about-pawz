"use client";

import { PageHeader } from "@/components/ads/ui";
import { FormatsView } from "@/components/ads/formats-view";

// Commerce Ad Formats (AC3) — the creative shapes serve can run,
// counted from the real library.
export default function FormatsPage() {
  return (
    <div>
      <PageHeader
        title="Commerce Ad Formats"
        description="The ad formats this platform serves today, and how many of each your library holds."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Catalog", href: "/ads/catalog" },
          { label: "Formats" },
        ]}
      />
      <FormatsView />
    </div>
  );
}
