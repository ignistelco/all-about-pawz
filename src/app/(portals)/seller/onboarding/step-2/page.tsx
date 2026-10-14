'use client'

// Step 2 — Before you start (Tree A). The document and information
// checklist for the bank-grade verification at Step 4, so nothing
// stalls mid-application.

import { useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"
import { cn } from "@/lib/utils"

const NEEDS = [
  {
    id: "legal",
    label: "Legal business name and address",
    detail: "Exactly as registered — this is the name on your seller record and tax filings.",
  },
  {
    id: "tax-id",
    label: "Tax ID (EIN or SSN) and the tax document",
    detail: "You'll enter the number (only the last four are ever stored) and provide the tax ID document at Step 4.",
  },
  {
    id: "gov-id",
    label: "Government-issued photo ID",
    detail: "For the business owner or authorized representative, provided at Step 4.",
  },
  {
    id: "resale",
    label: "Resale tax certificate",
    detail: "If you buy inventory for resale — provided at Step 4 so purchases settle correctly.",
  },
  {
    id: "bank",
    label: "Bank account for payouts",
    detail: "Account and routing numbers for the payout account (Step 3). Only last fours are stored.",
  },
  {
    id: "catalog",
    label: "Your product list",
    detail: "A spreadsheet of your items speeds up Step 6 — or add products one at a time later.",
  },
]

export default function Step2Page() {
  const [ready, setReady] = useState<Record<string, boolean>>({})

  return (
    <OnboardingShell
      step={2}
      title="Before you start"
      description="Have these ready and the application takes minutes. Verification is bank-grade: the platform reviews the documents at Step 4 before your store can sell."
      collectData={() => ({
        ready: Object.entries(ready).filter(([, v]) => v).map(([k]) => k),
      })}
    >
      <div className="space-y-3">
        {NEEDS.map((n) => (
          <label
            key={n.id}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-md border p-4 transition-colors",
              ready[n.id] ? "border-primary/50 bg-primary/5" : "hover:bg-muted/40"
            )}
          >
            <Checkbox
              checked={!!ready[n.id]}
              onCheckedChange={(v) => setReady((s) => ({ ...s, [n.id]: v === true }))}
              className="mt-0.5"
            />
            <span>
              <span className="block text-sm font-semibold">{n.label}</span>
              <span className="block text-xs text-muted-foreground">{n.detail}</span>
            </span>
          </label>
        ))}
        <p className="text-xs text-muted-foreground">
          You can save and return at any point — each step records to your application as you complete it.
        </p>
      </div>
    </OnboardingShell>
  )
}
