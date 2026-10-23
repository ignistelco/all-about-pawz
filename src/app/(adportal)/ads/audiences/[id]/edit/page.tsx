import { PageHeader } from "@/components/ads/ui";
import { AudienceDetail } from "@/components/ads/audience-detail";

// Edit an audience (Z1).
export default async function AudienceEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div>
      <PageHeader
        title="Edit Audience"
        description="Rename or re-target this saved audience."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Audiences", href: "/ads/audiences" },
          { label: "Edit" },
        ]}
      />
      <AudienceDetail audienceId={id} editable />
    </div>
  );
}
