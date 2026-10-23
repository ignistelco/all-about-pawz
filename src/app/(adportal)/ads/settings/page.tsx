import Link from "next/link";
import { PageHeader, CardGrid } from "@/components/ads/ui";

// Settings hub — every settings surface for the ad account, each one
// editing the real settings store it names.
export default function SettingsPage() {
  return (
    <div>
      <PageHeader
        title="Settings"
        description="Everything configurable about this ad account."
        breadcrumbs={[{ label: "Ad Center", href: "/ads" }, { label: "Settings" }]}
      />
      <CardGrid
        cards={[
          { label: "Account", description: "Identity, status, and billing summary.", href: "/ads/account" },
          { label: "Marketing Settings", description: "Default objective, CTA, landing domain, UTM tags.", href: "/ads/settings/marketing" },
          { label: "Branding Settings", description: "Brand name, logo, colors, suitability floor.", href: "/ads/settings/branding" },
          { label: "Targeting Defaults", description: "The targeting new audiences and campaigns start from.", href: "/ads/settings/targeting-defaults" },
          { label: "Team Members", description: "The roster and what each person can do.", href: "/ads/account/team" },
          { label: "Role Permissions", description: "What each role is allowed to do.", href: "/ads/account/team/permissions" },
          { label: "Account Tier", description: "Your tier and the path to the next.", href: "/ads/account/tiers" },
          { label: "Verification", description: "Business verification for this account.", href: "/ads/account/verification" },
          { label: "Notifications", description: "Which events create notifications.", href: "/ads/settings/notifications" },
          { label: "Billing", description: "Payment methods, invoices, and transactions.", href: "/ads/billing" },
        ]}
      />
      <p className="mt-6 text-sm text-neutral-500">
        Looking for API access?{" "}
        <Link href="/ads/settings/api" className="font-medium text-neutral-900 underline">
          API settings
        </Link>
      </p>
    </div>
  );
}
