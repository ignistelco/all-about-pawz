"use client";

import { PageHeader } from "@/components/ads/ui";
import { LeadsMethods } from "@/components/ads/leads-methods";

// Lead Generation Methods (AA4) — the methods that actually collect
// leads, with real counts by source.
export default function LeadMethodPage() {
  return (
    <div>
      <PageHeader
        title="Lead Generation Methods"
        description="How leads arrive — the form on the served ad, and forms on your own pages posting to the same endpoint."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Leads", href: "/ads/leads" },
          { label: "Methods" },
        ]}
      />
      <LeadsMethods />
    </div>
  );
}
