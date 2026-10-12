'use client'

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"

export default function BankInfoPage() {
  return (
    <OnboardingShell
      step={4}
      title="Bank info"
      description="Where should we send your payouts? Disbursements are issued on your payout schedule once this account is verified."
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="account-holder">Account holder name *</Label>
          <Input id="account-holder" name="accountHolder" placeholder="As it appears on the account" required />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="routing">Routing number *</Label>
            <Input
              id="routing"
              name="routingNumber"
              inputMode="numeric"
              maxLength={9}
              placeholder="9 digits"
              required
              autoComplete="off"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="account">Account number *</Label>
            <Input
              id="account"
              name="accountNumber"
              inputMode="numeric"
              placeholder=""
              required
              autoComplete="off"
            />
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Account type *</legend>
          <div className="flex gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="accountType" value="checking" defaultChecked className="accent-primary" />
              Checking
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="accountType" value="savings" className="accent-primary" />
              Savings
            </label>
          </div>
        </fieldset>

        <p className="text-xs text-muted-foreground">
          Bank details are encrypted at rest and only used for payouts. A small micro-deposit may be
          sent to verify the account.
        </p>
      </div>
    </OnboardingShell>
  )
}
