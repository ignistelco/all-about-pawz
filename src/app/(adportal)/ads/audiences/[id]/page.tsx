import { PageHeader } from "@/components/ads/ui";
import { AudienceDetail } from "@/components/ads/audience-detail";

// Audience detail (Z1).
export default async function AudiencePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div>
      <PageHeader
        title="Audience"
        description="This saved audience's targeting, size, and reach."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Audiences", href: "/ads/audiences" },
          { label: "Audience" },
        ]}
      />
      <AudienceDetail audienceId={id} editable={false} />
    </div>
  );
}
