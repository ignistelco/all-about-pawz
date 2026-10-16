'use client'

// Onboarding wizard shell — WIRED. Saving a step serializes the step's
// form and POSTs it to /api/seller/onboarding, which records the step in
// seller_onboarding_state — and, for the verification step (Step 4),
// files the verification_tasks packet + application record the admin
// review works from. Step completion shown here comes from that same
// API — never local state. The wizard is Tree A's ten steps
// (step-1…step-10); the old slug addresses redirect onto them.
//
// Sensitive values: full tax ids and bank account/routing numbers are
// stripped client-side before anything is sent — only their last four
// digits ever leave the browser (the API likewise stores last-four
// only). File inputs contribute { fileName, size, type } metadata to
// the verification submission's documents list; Step 4's document
// inputs ALSO upload the real file via /api/seller/onboarding/documents
// (private seller-documents bucket) and merge its storagePath into
// that list — see the step-4 page.

import { useEffect, useState } from "react"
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
  { slug: "step-1", label: "New-Seller Savings", description: "What selling here saves you — fees, programs, and the road to your first sale", icon: LayoutList },
  { slug: "step-2", label: "Before You Start", description: "Everything to have ready before the application", icon: FileCheck2 },
  { slug: "step-3", label: "Complete Onboarding", description: "Business profile and payout account — the core application", icon: Building2 },
  { slug: "step-4", label: "Business Verification", description: "Bank-grade verification: identity, tax documents, and your business record", icon: IdCard },
  { slug: "step-5", label: "Customer Favorites", description: "Featured placement preferences", icon: Star },
  { slug: "step-6", label: "Upload Item Spreadsheet", description: "Bring your catalog in bulk", icon: PackagePlus },
  { slug: "step-7", label: "Global Onboarding", description: "Choose the regions you sell in", icon: Globe2 },
  { slug: "step-8", label: "Referral Fee Schedule", description: "The fees that apply to your sales, in writing", icon: Landmark },
  { slug: "step-9", label: "Tax Classifications", description: "Tax identity and how your products are classified", icon: IdCard },
  { slug: "step-10", label: "Business Entity Type", description: "Your legal entity and the final review", icon: Building2 },
]

const stepHref = (slug: string) => `/seller/onboarding/${slug}`

interface OnboardingStateData {
  state: { step: string; status: string }[]
}

function useCompletedSteps() {
  const [completed, setCompleted] = useState<Set<string>>(new Set())
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetch("/api/seller/onboarding", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: OnboardingStateData | null) => {
        if (cancelled || !d) return
        setCompleted(
          new Set((d.state || []).filter((s) => s.status === "completed").map((s) => s.step)),
        )
        setLoaded(true)
      })
      .catch(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [])
  return { completed, loaded }
}

function StepNavigator({ current, completed }: { current: number; completed: Set<string> }) {
  return (
    <nav aria-label="Onboarding steps" className="rounded-xl border bg-card p-4">
      <ol className="space-y-1">
        {ONBOARDING_STEPS.map((step, i) => {
          const n = i + 1
          const isCurrent = n === current
          const isDone = completed.has(step.slug)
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
                      : isDone
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background"
                  )}
                >
                  {isDone && !isCurrent ? <Check className="h-3.5 w-3.5" /> : n}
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

/** Serialize a step form. Sensitive identifiers are reduced to last-four
 *  BEFORE the data can be posted anywhere. */
export function serializeStepForm(form: HTMLFormElement): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  const fd = new FormData(form)
  for (const [key, value] of fd.entries()) {
    if (value instanceof File) {
      if (value.size > 0) {
        data[key] = { fileName: value.name, size: value.size, type: value.type }
      }
      continue
    }
    if (data[key] === undefined) data[key] = value
    else if (Array.isArray(data[key])) (data[key] as unknown[]).push(value)
    else data[key] = [data[key], value]
  }
  // Document inputs are named doc-<id>: fold them into a documents list.
  const documents: unknown[] = []
  for (const key of Object.keys(data)) {
    if (key.startsWith("doc-")) {
      documents.push({ id: key.slice(4), ...(data[key] as Record<string, unknown>) })
      delete data[key]
    }
  }
  if (documents.length) data.documents = documents
  // Strip full identifiers → last four only.
  for (const key of Object.keys(data)) {
    const lower = key.toLowerCase()
    const v = data[key]
    if (typeof v !== "string") continue
    if (lower.includes("taxid") || lower === "tax_id") {
      data.tax_id_last4 = v.replace(/\D/g, "").slice(-4)
      delete data[key]
    } else if (lower.includes("accountnumber") || lower === "account_number") {
      data.account_last4 = v.replace(/\D/g, "").slice(-4)
      delete data[key]
    } else if (lower.includes("routing")) {
      data.routing_last4 = v.replace(/\D/g, "").slice(-4)
      delete data[key]
    }
  }
  return data
}

export function OnboardingShell({
  step,
  title,
  description,
  children,
  submitLabel = "Save & continue",
  collectData,
  onSave,
}: {
  step: number
  title: string
  description?: string
  children: React.ReactNode
  submitLabel?: string
  /** Extra state a step keeps outside form fields (checkbox groups) —
   *  merged into the saved step data. */
  collectData?: () => Record<string, unknown>
  /** Full save override (policy acceptance, first listing): receives the
   *  serialized step data; the shell's own step-state POST is skipped. */
  onSave?: (data: Record<string, unknown>) => Promise<void>
}) {
  const { completed } = useCompletedSteps()
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const total = ONBOARDING_STEPS.length
  const slug = ONBOARDING_STEPS[step - 1].slug
  const isDone = completed.has(slug)
  const backHref = step > 1 ? stepHref(ONBOARDING_STEPS[step - 2].slug) : null
  const nextHref = step < total ? stepHref(ONBOARDING_STEPS[step].slug) : null

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      const data = { ...serializeStepForm(e.currentTarget), ...(collectData ? collectData() : {}) }
      if (onSave) {
        await onSave(data)
      } else {
        const r = await fetch("/api/seller/onboarding", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ step: slug, status: "completed", data }),
        })
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || `Save failed (${r.status})`)
      }
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save this step")
    } finally {
      setSaving(false)
    }
  }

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
          <Badge variant={isDone ? "default" : "secondary"}>
            {isDone ? "Completed" : "In progress"}
          </Badge>
        </div>

        <Progress value={(step / total) * 100} className="mb-6" />

        <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
          <StepNavigator current={step} completed={completed} />

          <Card>
            <CardHeader>
              <CardTitle>{title}</CardTitle>
              {description && <CardDescription>{description}</CardDescription>}
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-6">
                {children}

                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription>
                    Saving records this step to your seller application. Our team reviews
                    submissions from the onboarding queue — you&apos;ll be notified when your
                    account is activated.
                  </AlertDescription>
                </Alert>

                {error && (
                  <div className="flex items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-200">
                    Couldn&apos;t save: {error}
                  </div>
                )}
                {saved && (
                  <div className="flex items-center gap-2 rounded-md bg-green-50 px-3 py-2 text-sm font-medium text-green-700 dark:bg-green-950 dark:text-green-200">
                    <Check className="h-4 w-4" /> Saved to your application. Continue when
                    you&apos;re ready.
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
                      disabled={saving}
                      className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
                    >
                      {saving ? "Saving…" : submitLabel}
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
                        href="/seller/dashboard"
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
