"use client";

import { UserCog } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { PortalThemeSetting } from "@/components/pawz/settings/PortalThemeSetting";
import { PayoutSetupPanel } from "@/components/pawz/telemed/PayoutSetupPanel";

// ============================================================================
// Personal Settings — the telemedicine console's OWN account settings page.
// The shared Header's account menu routes "Personal Settings" to
// 'profile'; until now the telemed shell gave the Header no navigation
// handler at all, so the item silently did nothing. The layout now routes
// 'profile' here. Same face as the other portals: the signed-in identity
// plus the Appearance pick, which follows the account across every shell
// (public.portal_user_preferences).
// ============================================================================

export default function TelemedProfilePage() {
  const currentUser = useAppStore((s) => s.currentUser);

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <UserCog className="size-5" />
          Personal Settings
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Settings for your own account — they follow you across every portal
          you sign in to.
        </p>
      </div>

      <section className="rounded-lg border bg-card p-6">
        <h2 className="mb-4 text-lg font-semibold">Account</h2>
        {currentUser ? (
          <dl className="grid gap-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Name</dt>
              <dd className="font-medium">{currentUser.name}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Email</dt>
              <dd className="font-medium">{currentUser.email}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Role</dt>
              <dd className="font-medium capitalize">
                {String(currentUser.role).replace(/_/g, " ")}
              </dd>
            </div>
            {currentUser.membershipRole ? (
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Membership</dt>
                <dd className="font-medium capitalize">
                  {String(currentUser.membershipRole).replace(/_/g, " ")}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">
            Your account details appear here once you are signed in.
          </p>
        )}
      </section>

      {/* §1.8 payout setup — renders only for veterinarian accounts
          (the panel checks the payout-setup API and stays silent for
          everyone else). */}
      <PayoutSetupPanel />

      <PortalThemeSetting />
    </div>
  );
}
