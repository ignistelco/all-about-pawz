"use client";

import { PageHeader } from "@/components/ads/ui";
import { StudioHub } from "@/components/ads/studio-hub";

// Ad Creative Studio (Z4) — the studio home over the real library.
export default function CreativesPage() {
  return (
    <div>
      <PageHeader
        title="Creative Studio"
        description="Your creatives, their delivery, and the studio's tools — create, generate, sync companions."
        breadcrumbs={[{ label: "Ad Center", href: "/ads" }, { label: "Creatives" }]}
      />
      <StudioHub />
    </div>
  );
}
