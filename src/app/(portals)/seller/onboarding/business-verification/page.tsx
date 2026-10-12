'use client'

import { useState } from "react"
import { Upload } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"

const DOCS = [
  { id: "registration", label: "Business registration certificate" },
  { id: "id", label: "Government-issued photo ID" },
  { id: "address", label: "Proof of business address" },
]

export default function BusinessVerificationPage() {
  const [uploaded, setUploaded] = useState<Record<string, boolean>>({})

  return (
    <OnboardingShell
      step={2}
      title="Business verification"
      description="Tell us about your business and upload verification documents. We use these to confirm you're a legitimate seller."
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="legal-name">Legal business name *</Label>
          <Input id="legal-name" name="legalName" placeholder="Acme Pet Supply Co." required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="dba">DBA (doing business as)</Label>
          <Input id="dba" name="dba" placeholder="Optional" />
        </div>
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
            <option>Sole proprietorship</option>
            <option>LLC</option>
            <option>Corporation</option>
            <option>Partnership</option>
            <option>Nonprofit</option>
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone">Business phone *</Label>
          <Input id="phone" name="phone" type="tel" placeholder="(555) 555-5555" required />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="address">Street address *</Label>
          <Input id="address" name="address" placeholder="123 Main St" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="city">City *</Label>
          <Input id="city" name="city" required />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="state">State *</Label>
            <Input id="state" name="state" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="zip">ZIP code *</Label>
            <Input id="zip" name="zip" required />
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Verification documents</h3>
        {DOCS.map((doc) => (
          <div
            key={doc.id}
            className="flex items-center justify-between rounded-md border-2 border-dashed p-4"
          >
            <div>
              <p className="text-sm font-medium">{doc.label}</p>
              <p className="text-xs text-muted-foreground">PDF, JPG, or PNG</p>
            </div>
            <button
              type="button"
              onClick={() => setUploaded((u) => ({ ...u, [doc.id]: true }))}
              className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
            >
              <Upload className="h-4 w-4" />
              {uploaded[doc.id] ? "Uploaded ✓" : "Upload"}
            </button>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          Document uploads are placeholders in this preview — file storage is not connected yet.
        </p>
      </div>
    </OnboardingShell>
  )
}
