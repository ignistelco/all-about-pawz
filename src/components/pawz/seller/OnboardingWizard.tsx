'use client'

import { useState } from "react"
import Link from "next/link"
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  FileCheck2,
  Globe2,
  IdCard,
  Info,
  Landmark,
  LayoutList,
  PackagePlus,
  Star,
  type LucideIcon,
} from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"

export type OnboardingStep = {
  slug: string
  label: string
  description: string
  icon: LucideIcon
}

export const ONBOARDING_STEPS: OnboardingStep[] = [
  { slug: "overview", label: "Overview", description: "What to expect and how the 8 steps work", icon: LayoutList },
  { slug: "business-verification", label: "Business Verification", description: "Legal business details and documents", icon: Building2 },
  { slug: "tax-identity", label: "Tax Identity", description: "Tax ID and business type", icon: IdCard },
  { slug: "bank-info", label: "Bank Info", description: "Payout account details", icon: Landmark },
  { slug: "policy-acceptance", label: "Policy Acceptance", description: "Review and accept seller policies", icon: FileCheck2 },
  { slug: "global-markets", label: "Global Markets", description: "Choose the regions you sell in", icon: Globe2 },
  { slug: "customer-favorites", label: "Customer Favorites", description: "Featured placement preferences", icon: Star },
  { slug: "first-listing", label: "First Listing", description: "Create your first product", icon: PackagePlus },
]

const stepHref = (slug: string) => `/seller/onboarding/${slug}`

function StepNavigator({ current }: { current: number }) {
  return (
    <nav aria-label="Onboarding steps" className="rounded-xl border bg-card p-4">
      <ol className="space-y-1">
        {ONBOARDING_STEPS.map((step, i) => {
          const n = i + 1
          const isCurrent = n === current
          const isPast = n < current
          return (
            <li key={step.slug}>
              <Link
                href={stepHref(step.slug)}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                  isCurrent
                    ? "bg-primary font-semibold text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs",
                    isCurrent
                      ? "border-primary-foreground/40"
                      : isPast
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background"
                  )}
                >
                  {isPast ? <Check className="h-3.5 w-3.5" /> : n}
                </span>
                <step.icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{step.label}</span>
              </Link>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

export function OnboardingShell({
  step,
  title,
  description,
  children,
  submitLabel = "Save & continue",
}: {
  step: number
  title: string
  description?: string
  children: React.ReactNode
  submitLabel?: string
}) {
  const [saved, setSaved] = useState(false)
  const total = ONBOARDING_STEPS.length
  const backHref = step > 1 ? stepHref(ONBOARDING_STEPS[step - 2].slug) : null
  const nextHref = step < total ? stepHref(ONBOARDING_STEPS[step].slug) : null

  return (
    <div className="min-h-full bg-background p-6 lg:p-8">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Seller Onboarding</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Step {step} of {total} — {ONBOARDING_STEPS[step - 1].label}
            </p>
          </div>
          <Badge variant="secondary">Draft</Badge>
        </div>

        <Progress value={(step / total) * 100} className="mb-6" />

        <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
          <StepNavigator current={step} />

          <Card>
            <CardHeader>
              <CardTitle>{title}</CardTitle>
              {description && <CardDescription>{description}</CardDescription>}
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  setSaved(true)
                }}
                className="space-y-6"
              >
                {children}

                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription>
                    Your progress will be saved when onboarding is enabled. Nothing you enter
                    here is stored yet.
                  </AlertDescription>
                </Alert>

                {saved && (
                  <div className="flex items-center gap-2 rounded-md bg-green-50 px-3 py-2 text-sm font-medium text-green-700">
                    <Check className="h-4 w-4" /> Saved. Continue when you&apos;re ready.
                  </div>
                )}

                <div className="flex items-center justify-between border-t pt-4">
                  <div>
                    {backHref ? (
                      <Link
                        href={backHref}
                        className="inline-flex items-center gap-1 rounded-md border px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted"
                      >
                        <ArrowLeft className="h-4 w-4" /> Back
                      </Link>
                    ) : (
                      <span />
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
                    >
                      {submitLabel}
                    </button>
                    {nextHref ? (
                      <Link
                        href={nextHref}
                        className="inline-flex items-center gap-1 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                      >
                        Continue <ArrowRight className="h-4 w-4" />
                      </Link>
                    ) : (
                      <Link
                        href="/seller"
                        className="inline-flex items-center gap-1 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                      >
                        Go to seller dashboard <ArrowRight className="h-4 w-4" />
                      </Link>
                    )}
                  </div>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
