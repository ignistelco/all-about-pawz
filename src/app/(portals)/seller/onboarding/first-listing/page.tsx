'use client'

import Link from "next/link"
import { ArrowRight, PackagePlus } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"

export default function FirstListingPage() {
  return (
    <OnboardingShell
      step={8}
      title="First listing"
      description="Give us a quick sketch of your first product. You can finish it in the full listing editor afterward."
      submitLabel="Save draft"
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="name">Product name *</Label>
          <Input id="name" name="name" placeholder="e.g. Grain-free salmon dog treats, 2 lb" required />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="price">Price (USD) *</Label>
            <Input id="price" name="price" inputMode="decimal" placeholder="24.99" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="quantity">Starting quantity *</Label>
            <Input id="quantity" name="quantity" inputMode="numeric" placeholder="50" required />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="category">Category *</Label>
          <select
            id="category"
            name="category"
            required
            defaultValue=""
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="" disabled>Select a category</option>
            <option>Dog food</option>
            <option>Dog toys</option>
            <option>Cat food</option>
            <option>Cat toys</option>
            <option>Grooming</option>
            <option>Health & wellness</option>
            <option>Accessories</option>
          </select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="description">Short description</Label>
          <textarea
            id="description"
            name="description"
            rows={3}
            placeholder="What makes this product special?"
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
        </div>

        <div className="flex items-start gap-3 rounded-md border bg-muted/40 p-4">
          <PackagePlus className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
          <div className="text-sm">
            <p className="font-semibold">Prefer the full editor?</p>
            <p className="mt-0.5 text-muted-foreground">
              Add photos, variants, and shipping details in the complete listing creator.
            </p>
            <Link
              href="/seller/catalog/listings/new"
              className="mt-2 inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Open the full listing editor <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    </OnboardingShell>
  )
}
