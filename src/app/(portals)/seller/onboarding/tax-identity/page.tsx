'use client'

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"

export default function TaxIdentityPage() {
  return (
    <OnboardingShell
      step={3}
      title="Tax identity"
      description="We need your tax information to issue payouts and tax documents (1099-K). This is encrypted and never displayed publicly."
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="business-type">Business type *</Label>
          <select
            id="business-type"
            name="businessType"
            required
            defaultValue=""
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="" disabled>Select a type</option>
            <option>Individual / sole proprietor</option>
            <option>LLC</option>
            <option>Corporation (C-corp / S-corp)</option>
            <option>Partnership</option>
            <option>Nonprofit</option>
          </select>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Tax ID type *</legend>
          <div className="flex gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="taxIdType" value="ein" defaultChecked className="accent-primary" />
              EIN (Employer Identification Number)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="taxIdType" value="ssn" className="accent-primary" />
              SSN (Social Security Number)
            </label>
          </div>
        </fieldset>

        <div className="space-y-2">
          <Label htmlFor="tax-id">Tax ID *</Label>
          <Input
            id="tax-id"
            name="taxId"
            inputMode="numeric"
            placeholder="XX-XXXXXXX"
            required
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            Your tax ID is transmitted securely and stored encrypted. Never share it outside this form.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="legal-name">Legal name (as on tax return) *</Label>
          <Input id="legal-name" name="legalName" required />
        </div>
      </div>
    </OnboardingShell>
  )
}
