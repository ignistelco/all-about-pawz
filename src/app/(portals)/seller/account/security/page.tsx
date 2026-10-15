"use client"

// Security — the seller's sign-in security facts and the REAL password
// path. Seller credentials live in the platform's auth system (created
// by the seller after activation, per the onboarding model); password
// changes run through the seller door's verified reset flow — there is
// no in-portal password store, and this page no longer renders a form
// that pretends otherwise. What it shows is read from the account
// record: sign-in email, account status, and enrollment state.

import Link from "next/link"
import { ShieldCheck, Smartphone, KeyRound } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, useSellerApi } from "@/components/pawz/seller/SellerData"
import { sellerTypeAllowsModule, type SellerShellData } from "@/lib/sellers/nav"

export default function SecurityPage() {
  const shell = useSellerApi<SellerShellData>("/api/seller/shell")

  if (shell.loading) return <SellerLoading label="Loading your security settings…" />

  const seller = shell.data?.seller

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <SellerPageHeader title="Security" description="Keep your seller account protected." />

      <div className="space-y-4 rounded-xl border bg-card p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <ShieldCheck className="h-4 w-4" /> Sign-in
        </h2>
        <div className="grid gap-3 rounded-md bg-muted/50 p-4 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Sign-in email</span>
            <span>{seller?.email ? String(seller.email) : "—"}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Sign-in method</span>
            <span>Email &amp; password at the seller door</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Account status</span>
            <span className="capitalize">{seller?.status ? String(seller.status) : "—"}</span>
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-md border p-4">
          <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
          <div className="text-sm">
            <p className="font-semibold">Change your password</p>
            <p className="mt-0.5 text-muted-foreground">
              Passwords are managed through the verified reset flow: sign out, choose
              &ldquo;Forgot your password?&rdquo; at the seller sign-in, and follow the link sent
              to your account email. The new password takes effect everywhere immediately.
            </p>
            <Link
              href="/access-seller"
              className="mt-2 inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Go to the seller sign-in
            </Link>
          </div>
        </div>
      </div>

      {/* 2FA */}
      <div className="rounded-xl border bg-card p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <Smartphone className="h-4 w-4" /> Two-factor authentication
        </h2>
        <div className="mt-4 flex items-center justify-between rounded-md bg-muted/50 p-4">
          <div>
            <p className="text-sm font-medium">Status: not enabled</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Two-factor authentication isn&apos;t available for seller accounts yet. When it
              launches, you&apos;ll enroll an authenticator app here.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
            Coming soon
          </span>
        </div>
      </div>

      {/* API access — a seller-TYPE entitlement (manufacturer brand and
          supplier accounts). The door renders only for entitled types;
          the route enforces the same rule server-side. */}
      {sellerTypeAllowsModule(seller?.seller_type as string | undefined, "api_access") && (
        <div className="rounded-xl border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <KeyRound className="h-4 w-4" /> API access
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Your account type integrates through the API. View your access and how
            credentials are provisioned.
          </p>
          <Link
            href="/seller/settings/api-access"
            className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Open API access
          </Link>
        </div>
      )}
    </div>
  )
}
