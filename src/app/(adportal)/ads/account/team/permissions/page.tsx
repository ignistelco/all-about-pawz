"use client";

import { PageHeader } from "@/components/ads/ui";
import { RolesEditor } from "@/components/ads/team-manager";

// Role-Based Permissions (AB6) — what each role can do in this ad
// account, over ad_account_roles with platform defaults until edited.

export default function TeamPermissionsPage() {
  return (
    <div>
      <PageHeader
        title="Role-Based Permissions"
        description="The capabilities each team role carries in this ad account."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Team Members", href: "/ads/account/team" },
          { label: "Permissions" },
        ]}
      />
      <RolesEditor />
    </div>
  );
}
