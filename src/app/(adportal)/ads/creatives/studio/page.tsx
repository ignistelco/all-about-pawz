"use client";

import { PageHeader } from "@/components/ads/ui";
import { StudioHub } from "@/components/ads/studio-hub";

// Ad Creative Studio (Z4).
export default function StudioPage() {
  return (
    <div>
      <PageHeader
        title="Creative Studio"
        description="Create, generate, and manage the creatives your campaigns serve."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Creatives", href: "/ads/creatives" },
          { label: "Studio" },
        ]}
      />
      <StudioHub />
    </div>
  );
}
