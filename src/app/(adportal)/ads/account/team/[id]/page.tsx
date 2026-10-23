import { PageHeader } from "@/components/ads/ui";
import { MemberView } from "@/components/ads/member-view";

// Team member detail (AB5).
export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div>
      <PageHeader
        title="Team Member"
        description="This member's role and standing on the ad account roster."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Team Members", href: "/ads/account/team" },
          { label: "Member" },
        ]}
      />
      <MemberView memberId={id} mode="view" />
    </div>
  );
}
