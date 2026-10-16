'use client'

// Step 9 — Tax classifications (Tree A). Two things: re-confirm the
// tax identity on file (last four shown; a new number re-files it
// through verification), and see the classification system that
// applies to your products (the platform's live tax rules).

import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"
import { field, useSellerApi } from "@/components/pawz/seller/SellerData"

interface TaxData {
  taxIdLast4: string | null
  rules: Record<string, unknown>[]
}

export default function Step9Page() {
  const tax = useSellerApi<TaxData>("/api/seller/tax")
  const [chosen, setChosen] = useState("")

  const classes = new Map<string, number>()
  for (const r of tax.data?.rules || []) {
    const key = field(r, "classification") !== "—" ? field(r, "classification") : field(r, "tax_type")
    classes.set(key, (classes.get(key) || 0) + 1)
  }

  return (
    <OnboardingShell
      step={9}
      title="Tax identity"
      description="Your tax identity, and how products are classified for tax on this marketplace."
      submitLabel="Save tax identity"
    >
      <div className="space-y-6">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Tax identity</h3>
          {tax.data?.taxIdLast4 ? (
            <p className="text-sm text-muted-foreground">
              Tax ID on file ending in <span className="font-medium text-foreground">{tax.data.taxIdLast4}</span>.
              Enter a new number below only if it has changed — a change re-files your tax verification.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              No tax ID on file. Enter it here (or at Step 4) so the platform can report your income.
            </p>
          )}
          <div className="max-w-sm space-y-2">
            <Label htmlFor="taxId">Tax ID (EIN or SSN)</Label>
            <Input id="taxId" name="taxId" inputMode="numeric" autoComplete="off" placeholder="Only the last four are stored" />
          </div>
          <div className="max-w-sm space-y-2">
            <Label htmlFor="w9">Form W-9</Label>
            <div className="flex items-center gap-3">
              <label className="cursor-pointer rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted">
                Choose file
                <input
                  type="file"
                  name="doc-w9"
                  className="sr-only"
                  onChange={(e) => setChosen(e.target.files?.[0]?.name || "")}
                />
              </label>
              {chosen && <span className="text-sm text-muted-foreground">{chosen}</span>}
            </div>
            <p className="text-xs text-muted-foreground">
              Saved with this step, it files a tax verification task for the review team. Your resale certificate lives at Step 4 with the rest of your verification documents.
            </p>
          </div>
        </section>

        <section className="space-y-3 border-t pt-5">
          <h3 className="text-sm font-semibold">Classifications in force</h3>
          {classes.size === 0 ? (
            <p className="text-sm text-muted-foreground">
              No tax rules are configured for this marketplace yet. When they are, the classifications
              applied to your products — goods, services, and their rates per jurisdiction — will be
              listed here and under Tax → Classifications.
            </p>
          ) : (
            <ul className="divide-y rounded-md border">
              {[...classes.entries()].map(([klass, count]) => (
                <li key={klass} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <span className="font-medium capitalize">{klass.replace(/_/g, " ")}</span>
                  <span className="text-muted-foreground">{count} rule{count === 1 ? "" : "s"}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </OnboardingShell>
  )
}
