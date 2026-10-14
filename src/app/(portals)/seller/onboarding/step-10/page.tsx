'use client'

// Step 10 — Business entity type (Tree A), and the final review.
// The entity type is recorded in this step's own onboarding record;
// the review
// summarizes the whole application from its real stores (seller
// record, step state, verification tasks) before the applicant
// finishes. Finishing does NOT activate the store — activation is
// the platform's decision after review (Sunny's onboarding model).

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"
import { field, useSellerApi } from "@/components/pawz/seller/SellerData"
import { cn } from "@/lib/utils"

const ENTITY_TYPES = [
  { id: "sole_proprietorship", label: "Sole proprietorship" },
  { id: "llc", label: "Limited liability company (LLC)" },
  { id: "corporation", label: "Corporation" },
  { id: "partnership", label: "Partnership" },
  { id: "nonprofit", label: "Nonprofit organization" },
]

interface OnboardingData {
  state: { step: string; status: string }[]
  verificationTasks: Record<string, unknown>[]
  application: Record<string, unknown> | null
}
interface ShellData {
  seller: { status?: string | null; seller_type?: string | null; legal_name?: string | null } | null
}

export default function Step10Page() {
  const onb = useSellerApi<OnboardingData>("/api/seller/onboarding")
  const shell = useSellerApi<ShellData>("/api/seller/shell")

  const completed = (onb.data?.state || []).filter((s) => s.status === "completed").length
  const tasks = onb.data?.verificationTasks || []
  const seller = shell.data?.seller

  return (
    <OnboardingShell
      step={10}
      title="Business entity type"
      description="The legal form of your business, and a final review of your application."
      submitLabel="Finish application"
    >
      <div className="space-y-6">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Entity type <span className="text-destructive">*</span></h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {ENTITY_TYPES.map((t) => (
              <label
                key={t.id}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-md border p-4 transition-colors hover:bg-muted/40",
                  "has-[:checked]:border-primary/60 has-[:checked]:bg-primary/5"
                )}
              >
                <input type="radio" name="entity_type" value={t.id} required className="accent-primary" />
                <span className="text-sm font-medium">{t.label}</span>
              </label>
            ))}
          </div>
          <div className="max-w-sm space-y-2">
            <Label htmlFor="formationState">State of formation</Label>
            <Input id="formationState" name="formation_state" placeholder="e.g. Tennessee" />
          </div>
        </section>

        <section className="space-y-3 border-t pt-5">
          <h3 className="text-sm font-semibold">Application review</h3>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div className="flex justify-between gap-4 border-b py-2">
              <dt className="text-muted-foreground">Legal name</dt>
              <dd className="font-medium">{seller ? field(seller as Record<string, unknown>, "legal_name") : "—"}</dd>
            </div>
            <div className="flex justify-between gap-4 border-b py-2">
              <dt className="text-muted-foreground">Seller type</dt>
              <dd className="font-medium capitalize">
                {seller?.seller_type ? String(seller.seller_type).replace(/_/g, " ") : "Set at Step 4"}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b py-2">
              <dt className="text-muted-foreground">Steps completed</dt>
              <dd className="font-medium">{completed} of 10</dd>
            </div>
            <div className="flex justify-between gap-4 border-b py-2">
              <dt className="text-muted-foreground">Verification filings</dt>
              <dd className="font-medium">{tasks.length} on file</dd>
            </div>
            <div className="flex justify-between gap-4 border-b py-2">
              <dt className="text-muted-foreground">Application record</dt>
              <dd className="font-medium">{onb.data?.application ? "Filed" : "Files at Step 4"}</dd>
            </div>
            <div className="flex justify-between gap-4 border-b py-2">
              <dt className="text-muted-foreground">Status</dt>
              <dd className="font-medium capitalize">{seller?.status ? String(seller.status) : "Applied"}</dd>
            </div>
          </dl>
          <p className="text-sm text-muted-foreground">
            Finishing records your entity type and completes the application. Your store activates when
            the platform finishes its review — a welcome email follows with your sign-in, and your
            dashboard tracks the decision.
          </p>
        </section>
      </div>
    </OnboardingShell>
  )
}
