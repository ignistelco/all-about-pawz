'use client'

import { useState } from "react"
import { FileText } from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"
import { cn } from "@/lib/utils"

const POLICIES = [
  {
    id: "seller-agreement",
    title: "Seller Agreement",
    summary: "Terms of selling on the All About Pawz marketplace, fee schedule, and account responsibilities.",
  },
  {
    id: "listing-policy",
    title: "Listing Policy",
    summary: "Accurate titles, images, and descriptions; prohibited items and claims (e.g. veterinary claims).",
  },
  {
    id: "fulfillment-sla",
    title: "Fulfillment & Shipping SLA",
    summary: "Ship within the stated handling time, provide tracking, and meet delivery promises.",
  },
  {
    id: "returns-refunds",
    title: "Returns & Refunds Policy",
    summary: "Accept returns per the platform policy, issue refunds promptly, and handle damaged-item claims.",
  },
  {
    id: "ip-policy",
    title: "Intellectual Property Policy",
    summary: "Only list items you have the rights to sell; respond to IP complaints within 48 hours.",
  },
  {
    id: "code-of-conduct",
    title: "Seller Code of Conduct",
    summary: "Fair pricing, no review manipulation, and professional communication with customers.",
  },
]

export default function PolicyAcceptancePage() {
  const [accepted, setAccepted] = useState<Record<string, boolean>>({})
  const allAccepted = POLICIES.every((p) => accepted[p.id])

  return (
    <OnboardingShell
      step={5}
      title="Policy acceptance"
      description="Review each policy and check the box to acknowledge it. All policies must be accepted to continue."
      submitLabel={allAccepted ? "Accept all & continue" : "Save & continue"}
    >
      <div className="space-y-3">
        {POLICIES.map((policy) => (
          <label
            key={policy.id}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-md border p-4 transition-colors",
              accepted[policy.id] ? "border-primary/50 bg-primary/5" : "hover:bg-muted/40"
            )}
          >
            <Checkbox
              checked={!!accepted[policy.id]}
              onCheckedChange={(v) => setAccepted((a) => ({ ...a, [policy.id]: v === true }))}
              className="mt-0.5"
            />
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-semibold">{policy.title}</span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{policy.summary}</p>
            </div>
          </label>
        ))}
        <p className="text-xs text-muted-foreground">
          {allAccepted
            ? "All policies accepted. Save to record your acceptance."
            : `${POLICIES.filter((p) => accepted[p.id]).length} of ${POLICIES.length} accepted.`}
        </p>
      </div>
    </OnboardingShell>
  )
}
