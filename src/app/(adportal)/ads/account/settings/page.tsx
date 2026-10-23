"use client";

import { PageHeader } from "@/components/ads/ui";
import { AccountSettingsForm } from "@/components/ads/settings-form";

// Account Settings (AB1) — the account's marketing and branding
// settings documents, edited here; identity, team, tiers, and
// verification live on their own account surfaces.

export default function AccountSettingsPage() {
  return (
    <div>
      <PageHeader
        title="Account Settings"
        description="Marketing and branding defaults for this ad account."
        breadcrumbs={[
          { label: "Ad Center", href: "/ads" },
          { label: "Account", href: "/ads/account" },
          { label: "Settings" },
        ]}
      />
      <div className="space-y-8">
        <section>
          <h2 className="mb-3 text-base font-semibold text-neutral-900">Marketing settings</h2>
          <AccountSettingsForm kind="marketing" />
        </section>
        <section>
          <h2 className="mb-3 text-base font-semibold text-neutral-900">Branding settings</h2>
          <AccountSettingsForm kind="branding" />
        </section>
      </div>
    </div>
  );
}
