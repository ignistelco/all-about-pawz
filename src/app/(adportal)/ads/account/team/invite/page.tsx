"use client";

import { PageHeader } from "@/components/ads/ui";
import { TeamManager } from "@/components/ads/team-manager";

// Invite (AB5) — the roster surface, whose top form is the invite.

export default function TeamInvitePage() {
  return (
    <div>
      <PageHeader
        title="Invite a Team Member"
        description="Add someone to the ad account roster with the role they should hold."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Team Members", href: "/ads/account/team" },
          { label: "Invite" },
        ]}
      />
      <TeamManager />
    </div>
  );
}
