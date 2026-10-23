"use client";

import { PageHeader } from "@/components/ads/ui";
import { ProgrammaticView } from "@/components/ads/programmatic-view";

// Exchange surface — partners, deals, and listings (AC5/U17).
export default function ExchangeSubPage() {
  return (
    <div>
      <PageHeader
        title="Exchange"
        description="Exchange partners, programmatic deals, and marketplace listings."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Exchange", href: "/ads/exchange" },
        ]}
      />
      <ProgrammaticView />
    </div>
  );
}
