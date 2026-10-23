"use client";

import { PageHeader } from "@/components/ads/ui";
import { SplitTestManager } from "@/components/ads/splits-manager";

// Experiments (Y4/AA2) — split tests and their measured results.
export default function ExperimentsPage() {
  return (
    <div>
      <PageHeader
        title="Experiments"
        description="Split tests across your campaigns and what each variant has delivered."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Analytics", href: "/ads/analytics" },
          { label: "Experiments" },
        ]}
      />
      <SplitTestManager />
    </div>
  );
}
