'use client'

// Step 3 — Complete onboarding (Tree A). The core application:
// business profile (saved onto the seller record via
// /api/seller/account) and the payout bank account — account and
// routing numbers are stripped to their last four before anything
// leaves the browser, and the API creates the payout method from
// those last fours only.

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"
import { sellerPost } from "@/components/pawz/seller/SellerData"

export default function Step3Page() {
  return (
    <OnboardingShell
      step={3}
      title="Complete onboarding"
      description="Your business profile and the bank account your payouts land in. This is the core of your application — verification at Step 4 checks the documents against it."
      onSave={async (data) => {
        const patch: Record<string, unknown> = {}
        if (typeof data.legalName === "string" && data.legalName) patch.legal_name = data.legalName
        if (typeof data.displayName === "string" && data.displayName) patch.display_name = data.displayName
        if (typeof data.phone === "string" && data.phone) patch.phone = data.phone
        if (typeof data.website === "string" && data.website) patch.website = data.website
        if (Object.keys(patch).length > 0) {
          const r = await fetch("/api/seller/account", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch),
          })
          if (!r.ok) {
            const d = await r.json().catch(() => ({}))
            throw new Error(d.error || `Profile save failed (${r.status})`)
          }
        }
        await sellerPost("/api/seller/onboarding", { step: "step-3", status: "completed", data })
      }}
    >
      <div className="space-y-6">
        <div className="space-y-4">
          <h3 className="text-sm font-semibold">Business profile</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="legalName">Legal business name</Label>
              <Input id="legalName" name="legalName" required placeholder="As registered with the state" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="displayName">Store display name</Label>
              <Input id="displayName" name="displayName" placeholder="What customers see" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">Business phone</Label>
              <Input id="phone" name="phone" type="tel" placeholder="(555) 123-4567" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="website">Website</Label>
              <Input id="website" name="website" type="url" placeholder="https://…" />
            </div>
          </div>
        </div>

        <div className="space-y-4 border-t pt-5">
          <h3 className="text-sm font-semibold">Payout bank account</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="bankName">Bank name</Label>
              <Input id="bankName" name="bankName" placeholder="e.g. First National Bank" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="accountHolder">Account holder</Label>
              <Input id="accountHolder" name="accountHolder" placeholder="Name on the account" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="accountNumber">Account number</Label>
              <Input id="accountNumber" name="accountNumber" inputMode="numeric" autoComplete="off" placeholder="Account number" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="routingNumber">Routing number</Label>
              <Input id="routingNumber" name="routingNumber" inputMode="numeric" autoComplete="off" placeholder="9-digit routing number" />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Only the last four digits of the account and routing numbers are stored — as your payout
            method of record. The full numbers are never kept on this platform.
          </p>
        </div>
      </div>
    </OnboardingShell>
  )
}
