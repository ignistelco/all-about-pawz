import { PageHeader } from "@/components/ads/ui";
import { MemberView } from "@/components/ads/member-view";

// Remove a team member (AB5).
export default async function MemberRemovePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div>
      <PageHeader
        title="Remove Team Member"
        description="Take this member off the ad account roster."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Team Members", href: "/ads/account/team" },
          { label: "Remove" },
        ]}
      />
      <MemberView memberId={id} mode="remove" />
    </div>
  );
}
