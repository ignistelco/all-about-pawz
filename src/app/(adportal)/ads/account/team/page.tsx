"use client";

import { PageHeader } from "@/components/ads/ui";
import { TeamManager } from "@/components/ads/team-manager";

// Team Member Management (AB5) — the ad account's real roster over
// ad_team_members: invite, role, suspend, remove.

export default function TeamPage() {
  return (
    <div>
      <PageHeader
        title="Team Members"
        description="Who can work in this ad account, and what each role lets them do."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Team Members" },
        ]}
      />
      <TeamManager />
    </div>
  );
}
