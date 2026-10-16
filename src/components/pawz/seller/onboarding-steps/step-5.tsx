'use client'

import { useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"
import { cn } from "@/lib/utils"

const PLACEMENTS = [
  { id: "homepage", label: "Homepage carousel", detail: "Rotating featured products on the storefront" },
  { id: "category", label: "Category spotlight", detail: "Top placement in your best categories" },
  { id: "deals", label: "Deals & promotions", detail: "Eligible for sale events and coupon pages" },
  { id: "email", label: "Email newsletters", detail: "Consideration for curated customer emails" },
]

const CATEGORIES = ["Dog food", "Dog toys", "Cat food", "Cat toys", "Grooming", "Health & wellness", "Accessories"]

export default function CustomerFavoritesPage() {
  const [placements, setPlacements] = useState<Record<string, boolean>>({})
  const [categories, setCategories] = useState<Record<string, boolean>>({})

  const toggle = (
    setter: React.Dispatch<React.SetStateAction<Record<string, boolean>>>,
    id: string,
    value: boolean | "indeterminate"
  ) => setter((s) => ({ ...s, [id]: value === true }))

  return (
    <OnboardingShell
      step={5}
      title="Customer favorites"
      description="Tell us where you'd like your products to be featured. Placement is merit-based — strong ratings and fulfillment performance earn more visibility."
      collectData={() => ({
        placements: Object.entries(placements).filter(([, v]) => v).map(([k]) => k),
        primary_categories: Object.entries(categories).filter(([, v]) => v).map(([k]) => k),
      })}
    >
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Featured placement interests</h3>
        {PLACEMENTS.map((p) => (
          <label
            key={p.id}
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-md border p-4 transition-colors",
              placements[p.id] ? "border-primary/50 bg-primary/5" : "hover:bg-muted/40"
            )}
          >
            <Checkbox
              checked={!!placements[p.id]}
              onCheckedChange={(v) => toggle(setPlacements, p.id, v)}
            />
            <div>
              <p className="text-sm font-semibold">{p.label}</p>
              <p className="text-xs text-muted-foreground">{p.detail}</p>
            </div>
          </label>
        ))}
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold">Primary categories</h3>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <label
              key={c}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors",
                categories[c] ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted"
              )}
            >
              <Checkbox
                checked={!!categories[c]}
                onCheckedChange={(v) => toggle(setCategories, c, v)}
                className="sr-only"
              />
              {c}
            </label>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="tagline">Brand tagline</Label>
        <Input
          id="tagline"
          name="tagline"
          placeholder="e.g. Small-batch treats for happy pups"
          maxLength={80}
        />
        <p className="text-xs text-muted-foreground">Shown on your storefront and featured placements.</p>
      </div>
    </OnboardingShell>
  )
}
