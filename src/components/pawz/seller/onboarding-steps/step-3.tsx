'use client'

// Step 3 — Bank info (§1.4). The payout bank account: account and
// routing numbers are stripped to their last four before anything
// leaves the browser (serializeStepForm), and POST /api/seller/onboarding
// creates the seller_payment_methods row from those last fours only —
// the full numbers are never stored on this platform.

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"
import { sellerPost } from "@/components/pawz/seller/SellerData"

export default function Step3Page() {
  return (
    <OnboardingShell
      step={3}
      title="Bank info"
      description="The bank account your payouts land in. Verification at Step 4 checks your documents against the business named at Step 2."
      onSave={async (data) => {
        // The payment-method label the API stamps is the bank's name.
        const bankLabel =
          typeof data.bankName === "string" && data.bankName ? data.bankName : "Bank account"
        await sellerPost("/api/seller/onboarding", {
          step: "step-3",
          status: "completed",
          data: { ...data, bank_label: bankLabel },
        })
      }}
    >
      <div className="space-y-4">
        <h3 className="text-sm font-semibold">Payout bank account</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="bankName">Bank name <span className="text-destructive">*</span></Label>
            <Input id="bankName" name="bankName" required placeholder="e.g. First National Bank" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="accountHolder">Account holder <span className="text-destructive">*</span></Label>
            <Input id="accountHolder" name="accountHolder" required placeholder="Name on the account" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="accountNumber">Account number <span className="text-destructive">*</span></Label>
            <Input id="accountNumber" name="accountNumber" required inputMode="numeric" autoComplete="off" placeholder="Account number" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="routingNumber">Routing number <span className="text-destructive">*</span></Label>
            <Input id="routingNumber" name="routingNumber" required inputMode="numeric" autoComplete="off" placeholder="9-digit routing number" />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Only the last four digits of the account and routing numbers are stored — as your payout
          method of record (seller_payment_methods). The full numbers are never kept on this
          platform.
        </p>
      </div>
    </OnboardingShell>
  )
}
