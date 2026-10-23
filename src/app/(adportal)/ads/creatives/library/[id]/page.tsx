import { PageHeader } from "@/components/ads/ui";
import { CreativeDetail } from "@/components/ads/creative-detail";

// Creative detail (Z6) — the creative, its numbers, its fields.
export default async function CreativeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div>
      <PageHeader
        title="Creative"
        description="Delivery and fields for this creative."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Creatives", href: "/ads/creatives" },
          { label: "Library", href: "/ads/creatives/library" },
          { label: "Creative" },
        ]}
      />
      <CreativeDetail creativeId={id} />
    </div>
  );
}
