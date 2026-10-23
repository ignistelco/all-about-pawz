import { PageHeader } from "@/components/ads/ui";
import { MemberView } from "@/components/ads/member-view";

// Edit a team member (AB5).
export default async function MemberEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div>
      <PageHeader
        title="Edit Team Member"
        description="Change this member's role or standing."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Team Members", href: "/ads/account/team" },
          { label: "Edit" },
        ]}
      />
      <MemberView memberId={id} mode="edit" />
    </div>
  );
}
