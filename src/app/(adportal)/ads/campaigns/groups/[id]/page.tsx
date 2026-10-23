import { PageHeader } from "@/components/ads/ui";
import { GroupDetail } from "@/components/ads/group-detail";

// Ad group detail (Y12) — the group's real placements, targeting,
// budget, delivery, and frequency settings, editable in place.

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div>
      <PageHeader
        title="Ad Group"
        description="This group's delivery settings — serve reads the same row."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Campaigns", href: "/ads/campaigns" },
          { label: "Ad Groups", href: "/ads/campaigns/groups" },
          { label: "Group" },
        ]}
      />
      <GroupDetail groupId={id} />
    </div>
  );
}
