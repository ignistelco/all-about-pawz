'use client'

import { useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"
import { cn } from "@/lib/utils"

const REGIONS = [
  { id: "us", label: "United States", detail: "All 50 states" },
  { id: "ca", label: "Canada", detail: "English and French listings" },
  { id: "uk", label: "United Kingdom", detail: "GBP pricing" },
  { id: "eu", label: "European Union", detail: "EUR pricing, VAT handling required" },
  { id: "au", label: "Australia", detail: "AUD pricing" },
]

export default function GlobalMarketsPage() {
  const [selected, setSelected] = useState<Record<string, boolean>>({ us: true })

  return (
    <OnboardingShell
      step={6}
      title="Global markets"
      description="Choose the regions where you want to sell. You can add or remove regions later from settings."
    >
      <div className="space-y-3">
        {REGIONS.map((region) => (
          <label
            key={region.id}
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-md border p-4 transition-colors",
              selected[region.id] ? "border-primary/50 bg-primary/5" : "hover:bg-muted/40"
            )}
          >
            <Checkbox
              checked={!!selected[region.id]}
              onCheckedChange={(v) => setSelected((s) => ({ ...s, [region.id]: v === true }))}
            />
            <div>
              <p className="text-sm font-semibold">{region.label}</p>
              <p className="text-xs text-muted-foreground">{region.detail}</p>
            </div>
          </label>
        ))}
        <p className="text-xs text-muted-foreground">
          Each region may have its own tax, shipping, and compliance requirements. Currency
          conversion is handled at checkout.
        </p>
      </div>
    </OnboardingShell>
  )
}
