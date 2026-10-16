'use client'

// /seller/onboarding/wizard — THE seller onboarding wizard (Sunny,
// 2026-10-16): ONE sequential 10-step wizard (§1.1–§1.9) instead of ten
// independent step pages. The step is chosen by ?step=N (1–10, or a
// step slug / named route); with no step — the Resume entry — it lands
// on the first incomplete step from the seller's saved state
// (GET /api/seller/onboarding). Sequential gating lives in the step
// shell (WizardStepShell): a locked step renders its lock + resume
// affordance, never its form. Every legacy step/named route redirects
// here at its matching step.

import { Suspense, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Step1Page from "@/components/pawz/seller/onboarding-steps/step-1"
import Step2Page from "@/components/pawz/seller/onboarding-steps/step-2"
import Step3Page from "@/components/pawz/seller/onboarding-steps/step-3"
import Step4Page from "@/components/pawz/seller/onboarding-steps/step-4"
import Step5Page from "@/components/pawz/seller/onboarding-steps/step-5"
import Step6Page from "@/components/pawz/seller/onboarding-steps/step-6"
import Step7Page from "@/components/pawz/seller/onboarding-steps/step-7"
import Step8Page from "@/components/pawz/seller/onboarding-steps/step-8"
import Step9Page from "@/components/pawz/seller/onboarding-steps/step-9"
import Step10Page from "@/components/pawz/seller/onboarding-steps/step-10"
import {
  SELLER_ONBOARDING_TOTAL,
  completedStepSlugs,
  firstIncompleteStep,
  stepDefFromParam,
  wizardHref,
} from "@/lib/sellers/onboarding-steps"

const STEP_COMPONENTS = [
  Step1Page,
  Step2Page,
  Step3Page,
  Step4Page,
  Step5Page,
  Step6Page,
  Step7Page,
  Step8Page,
  Step9Page,
  Step10Page,
]

function WizardInner() {
  const router = useRouter()
  const params = useSearchParams()
  const def = stepDefFromParam(params.get("step"))

  // No (or unparseable) step: resume — land on the first incomplete
  // step from saved state. All steps complete → the review step.
  useEffect(() => {
    if (def) return
    let cancelled = false
    fetch("/api/seller/onboarding", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { state?: { step: string; status: string }[] } | null) => {
        if (cancelled) return
        const first = firstIncompleteStep(completedStepSlugs(d?.state || []))
        router.replace(wizardHref(Math.min(first, SELLER_ONBOARDING_TOTAL)))
      })
      .catch(() => {
        if (!cancelled) router.replace(wizardHref(1))
      })
    return () => {
      cancelled = true
    }
  }, [def, router])

  if (!def) {
    return (
      <div className="min-h-full bg-background p-6 lg:p-8">
        <p className="text-sm text-muted-foreground">Finding where you left off…</p>
      </div>
    )
  }

  const StepComponent = STEP_COMPONENTS[def.n - 1]
  return <StepComponent />
}

export default function SellerOnboardingWizardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-full bg-background p-6 lg:p-8">
          <p className="text-sm text-muted-foreground">Loading the onboarding wizard…</p>
        </div>
      }
    >
      <WizardInner />
    </Suspense>
  )
}
