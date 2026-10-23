"use client";

import { PageHeader } from "@/components/ads/ui";
import { LibraryTools } from "@/components/ads/library-tools";

// Creative Library tools (Z6) — search and bulk actions over the real
// library.
export default function LibraryToolPage() {
  return (
    <div>
      <PageHeader
        title="Library Tools"
        description="Search your creatives and act on several at once."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Creatives", href: "/ads/creatives" },
          { label: "Library", href: "/ads/creatives/library" },
          { label: "Tools" },
        ]}
      />
      <LibraryTools />
    </div>
  );
}
